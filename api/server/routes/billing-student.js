/**
 * Student verification for the 50% Pro Student plan.
 *
 * POST /submit  - college email + student ID image; sends the OTP.
 * POST /verify  - the OTP; approval is immediate on success.
 * POST /resend  - new code, max 3 per hour.
 * GET  /status  - the caller's verification state.
 * Admin: list submissions, stream an ID image, revoke a verification.
 */
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const { SystemCapabilities } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const requireAdminMfa = require('~/server/middleware/requireAdminMfa');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { assertSafeUpload } = require('~/server/utils/magicBytes');
const student = require('~/server/services/billing/student');

const router = express.Router();
const authed = requireJwtAuth;
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: student.MAX_BYTES } });

const STATUS_BY_ERROR = {
  student_email_domain: [400, 'Enter a valid email address.'],
  student_college_invalid: [400, 'Enter your college name.'],
  student_id_required: [400, 'Upload a photo of your student ID.'],
  student_id_too_large: [413, 'The ID image must be 5 MB or smaller.'],
  student_id_type: [415, 'Upload a JPEG, PNG or PDF.'],
  student_submission_limit: [429, 'Too many submissions. Try again in 30 days.'],
  student_email_in_use: [409, 'That college email is already linked to another account.'],
  student_id_duplicate: [409, 'That student ID is already used by another account.'],
  student_no_pending: [400, 'Start the verification first.'],
  student_code_expired: [400, 'The code expired. Request a new one.'],
  student_code_attempts: [429, 'Too many wrong codes. Request a new one.'],
  student_code_invalid: [400, 'That code is not correct.'],
  student_resend_limit: [429, 'Too many codes requested. Try again later.'],
};

function fail(res, error) {
  const [status, message] = STATUS_BY_ERROR[error] || [400, 'Verification failed.'];
  return res.status(status).json({ error, message });
}

/** Admin access to student data is audited (who looked, at what, when). */
async function audit(req, action, target, extra = {}) {
  try {
    await mongoose.connection.db.collection('ops_audit').insertOne({
      _id: `student:${action}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      action: `student.${action}`,
      actor: req.user?.id,
      actorEmail: req.user?.email,
      target,
      ...extra,
      at: new Date(),
    });
  } catch {
    // Auditing must not break the action.
  }
}

/**
 * Shared per-user burst guards: Redis-backed (rate-limit-redis) when
 * USE_REDIS=true via limiterCache, in-memory per process otherwise.
 */
function buildLimiter(prefix, max, message) {
  try {
    const rateLimit = require('express-rate-limit');
    const { limiterCache } = require('@librechat/api');
    return rateLimit({
      windowMs: 60 * 1000,
      max,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => String(req.user?.id || req.user?._id || 'anonymous'),
      handler: (_req, res) => res.status(429).json({ message }),
      store: limiterCache(prefix),
    });
  } catch {
    const hits = new Map();
    return (req, res, next) => {
      const key = String(req.user?.id || 'anonymous');
      const now = Date.now();
      const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
      list.push(now);
      hits.set(key, list);
      if (list.length > max) {
        return res.status(429).json({ message });
      }
      return next();
    };
  }
}

const submitLimiter = buildLimiter(
  'student_submit_limiter',
  parseInt(process.env.STUDENT_SUBMIT_MAX, 10) || 5,
  'Too many attempts. Try again in a minute.',
);
const verifyLimiter = buildLimiter(
  'student_verify_limiter',
  parseInt(process.env.STUDENT_VERIFY_MAX, 10) || 15,
  'Too many attempts. Try again in a minute.',
);

router.get('/status', authed, async (req, res) => {
  try {
    return res.json(await student.status(req.user.id));
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.post('/submit', authed, submitLimiter, upload.single('id'), async (req, res) => {
  try {
    if (req.file) {
      try {
        await assertSafeUpload(
          {
            buffer: req.file.buffer,
            mimetype: req.file.mimetype,
            originalname: req.file.originalname,
            size: req.file.size,
          },
          {
            scannerUrl: process.env.UPLOAD_SCAN_URL,
            timeoutMs: Number(process.env.UPLOAD_SCAN_TIMEOUT_MS) || undefined,
          },
        );
      } catch (scanError) {
        if (scanError?.name === 'UploadScanError') {
          return res
            .status(scanError.statusCode || 400)
            .json({ error: scanError.code, message: scanError.message, code: scanError.code });
        }
        throw scanError;
      }
    }
    const result = await student.submit({
      userId: req.user.id,
      email: req.body?.email,
      college: req.body?.college,
      file: req.file,
    });
    if (result.error) return fail(res, result.error);
    return res.json({ id: result.id, pending: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.post('/verify', authed, verifyLimiter, async (req, res) => {
  try {
    const result = await student.verify({ userId: req.user.id, code: req.body?.code });
    if (result.error) return fail(res, result.error);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.post('/resend', authed, async (req, res) => {
  try {
    const result = await student.resend({ userId: req.user.id });
    if (result.error) return fail(res, result.error);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/* Admin */
router.get('/admin/list', authed, requireAdminMfa, requireAdminAccess, async (req, res) => {
  try {
    const status = ['pending', 'approved', 'revoked'].includes(String(req.query.status))
      ? String(req.query.status)
      : undefined;
    const items = await student.list({
      status,
      limit: Number(req.query.limit) || 50,
      offset: Number(req.query.offset) || 0,
    });
    return res.json({ items });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.get('/admin/:id/image', authed, requireAdminMfa, requireAdminAccess, async (req, res) => {
  try {
    const file = await student.image(req.params.id);
    if (!file) return res.status(404).json({ message: 'Image not available' });
    await audit(req, 'image_view', req.params.id);
    res.setHeader('Content-Type', file.mime || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(file.buffer);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.post('/admin/revoke', authed, requireAdminMfa, requireAdminAccess, async (req, res) => {
  try {
    const { userId, note } = req.body || {};
    if (!userId) return res.status(400).json({ message: 'userId is required' });
    await student.revoke(userId, note);
    await audit(req, 'revoke', String(userId), { note: String(note || '').slice(0, 200) });
    return res.json({ revoked: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

module.exports = router;
