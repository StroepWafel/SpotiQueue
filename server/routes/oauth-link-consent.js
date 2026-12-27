const express = require('express');

const router = express.Router({ mergeParams: true });

router.get('/state', async (req, res) => {
  try {
    const pending = req.session?.pendingGuestOAuthLink;
    if (!pending || pending.instanceId !== req.instanceId) {
      return res.json({ pending: false });
    }
    res.json({
      pending: true,
      provider: pending.provider || 'google',
      guest_username: pending.guestUsername || null,
      guest_email: pending.guestEmail || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/confirm', async (req, res) => {
  try {
    const pending = req.session?.pendingGuestOAuthLink;
    if (!pending || pending.instanceId !== req.instanceId) {
      return res.status(400).json({ error: 'No pending OAuth link' });
    }
    delete req.session.pendingGuestOAuthLink;
    await new Promise((resolve, reject) => {
      req.session.save((err) => (err ? reject(err) : resolve()));
    });
    res.json({ success: true, fingerprint_id: pending.fingerprintId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/decline', async (req, res) => {
  try {
    delete req.session.pendingGuestOAuthLink;
    await new Promise((resolve, reject) => {
      req.session.save((err) => (err ? reject(err) : resolve()));
    });
    res.json({ success: true, declined: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;