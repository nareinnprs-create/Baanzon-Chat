const express = require('express');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const service = require('~/server/services/luckyDraw');

const router = express.Router();

/** Public campaign info: prize, window, phase, published seed hash. */
router.get('/', async (_req, res) => {
  try {
    return res.json(await service.publicInfo());
  } catch {
    return res.status(500).json({ message: 'Could not load the draw.' });
  }
});

/** Authenticated: enroll a missed signup, then return this user's entry. */
router.get('/status', requireJwtAuth, async (req, res) => {
  try {
    const user = await service.findUser(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    await service.maybeAutoEnroll(user);
    return res.json(await service.status(user));
  } catch {
    return res.status(500).json({ message: 'Could not load your entry.' });
  }
});

/** Existing accounts opt in with one tap. Idempotent. */
router.post('/enter', requireJwtAuth, async (req, res) => {
  try {
    if (!service.enabled()) {
      return res.status(404).json({ message: 'The draw is not running.' });
    }
    const user = await service.findUser(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const entry = await service.optIn(user);
    const status = await service.status(user);
    if (!entry) {
      return res.status(409).json({
        message:
          status.phase === 'open'
            ? 'Add a verified email and a phone number before entering.'
            : 'The draw is closed.',
        ...status,
      });
    }
    return res.json({ entered: true, entryNumber: entry.entryNumber, ...status });
  } catch {
    return res.status(500).json({ message: 'Could not enter the draw.' });
  }
});

module.exports = router;
