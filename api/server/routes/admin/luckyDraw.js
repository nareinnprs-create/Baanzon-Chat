const express = require('express');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { createRouteAudit } = require('@librechat/api');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const service = require('~/server/services/luckyDraw');
const db = require('~/models');

const router = express.Router();
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

router.use(requireJwtAuth, requireAdminMfa, requireAdminAccess);

router.get('/', async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 100;
    const skip = Number(req.query.skip) || 0;
    const [data, info] = await Promise.all([
      service.listEntries({ limit, skip }),
      service.publicInfo(),
    ]);
    return res.json({ ...data, campaign: info });
  } catch {
    return res.status(500).json({ message: 'Could not list entries.' });
  }
});

router.get('/export', async (_req, res) => {
  try {
    const csv = await service.exportCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="lucky-draw-entries.csv"');
    return res.send(csv);
  } catch {
    return res.status(500).json({ message: 'Could not export entries.' });
  }
});

const auditLuckyDraw = (action) =>
  createRouteAudit({
    recordAuditEntry: db.recordAuditEntry,
    action,
    target: (req) => ({
      type: 'lucky_draw',
      ...(typeof req.body?.userId === 'string' ? { id: req.body.userId } : {}),
    }),
  });

router.post('/draw', auditLuckyDraw('admin.lucky_draw_draw'), async (req, res) => {
  try {
    const draw = await service.runDraw(req.user?.email || req.user?.id);
    return res.json({ draw });
  } catch (error) {
    return res.status(400).json({ message: String(error?.message || 'Draw failed.') });
  }
});

router.post('/invite', async (_req, res) => {
  try {
    return res.json(await service.inviteExistingUsers());
  } catch (error) {
    return res.status(400).json({ message: String(error?.message || 'Invite failed.') });
  }
});

router.post('/notify', async (_req, res) => {
  try {
    return res.json(await service.notifyWinners());
  } catch (error) {
    return res.status(400).json({ message: String(error?.message || 'Notify failed.') });
  }
});

router.post('/disqualify', auditLuckyDraw('admin.lucky_draw_disqualified'), async (req, res) => {
  try {
    const userId = String(req.body?.userId || '');
    if (!userId) {
      return res.status(400).json({ message: 'userId is required' });
    }
    return res.json(await service.disqualify(userId, req.body?.reason));
  } catch {
    return res.status(500).json({ message: 'Could not disqualify the entry.' });
  }
});

module.exports = router;
