const express = require('express');
const { fingerprintGenerateLimiter, fingerprintValidateLimiter } = require('../middleware/platformSpotifyRateLimit');
const { queryOne, query } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { getGuestAuthRequirements } = require('../utils/guest-auth');
const { resolveGuestFingerprint, newGuestFingerprintId, setGuestFingerprintCookie } = require('../utils/guestFingerprint');

const router = express.Router({ mergeParams: true });

router.post('/generate', fingerprintGenerateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req) || newGuestFingerprintId();
    const username = req.body.username || null;
    const requireUsername = (await getConfig(instanceId, 'require_username')) === 'true';

    const existing = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );

    if (!existing) {
      const now = Math.floor(Date.now() / 1000);
      if (requireUsername && !username) {
        return res.status(400).json({ error: 'Username is required', requires_username: true });
      }
      await query(
        `INSERT INTO fingerprints (instance_id, id, first_seen, last_queue_attempt, cooldown_expires, status, username)
         VALUES ($1, $2, $3, NULL, NULL, 'active', $4)
         ON CONFLICT (instance_id, id) DO NOTHING`,
        [instanceId, fingerprintId, now, username]
      );
    } else {
      if (username && !existing.username) {
        await query(
          'UPDATE fingerprints SET username = $3 WHERE instance_id = $1 AND id = $2',
          [instanceId, fingerprintId, username]
        );
      }
      if (requireUsername && !existing.username && !username) {
        return res.status(400).json({ error: 'Username is required', requires_username: true });
      }
    }

    setGuestFingerprintCookie(res, fingerprintId);

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    const authReq = await getGuestAuthRequirements(instanceId, fingerprint);

    res.json({
      ready: true,
      username: fingerprint.username,
      requires_username: requireUsername && !fingerprint.username,
      requires_github_auth: authReq.needsGithubAuth,
      requires_google_auth: authReq.needsGoogleAuth,
      github_oauth_configured: authReq.githubOAuthConfigured,
      google_oauth_configured: authReq.googleOAuthConfigured
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/validate', fingerprintValidateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req);
    const requireUsername = (await getConfig(instanceId, 'require_username')) === 'true';

    if (!fingerprintId) return res.status(400).json({ error: 'No fingerprint provided' });

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!fingerprint) return res.status(400).json({ error: 'Invalid fingerprint' });
    if (requireUsername && !fingerprint.username) {
      return res.status(400).json({ error: 'Username is required', requires_username: true });
    }
    if (fingerprint.status === 'blocked') {
      return res.status(403).json({ error: 'Device is blocked from queueing songs.' });
    }

    const now = Math.floor(Date.now() / 1000);
    const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
    if (cooldownEnabled && fingerprint.cooldown_expires && fingerprint.cooldown_expires > now) {
      return res.status(429).json({
        error: 'Please wait before queueing another song!',
        cooldown_remaining: fingerprint.cooldown_expires - now
      });
    }

    res.json({ valid: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;