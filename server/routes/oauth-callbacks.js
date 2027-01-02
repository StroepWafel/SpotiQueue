const express = require('express');
const { queryOne } = require('../db/pool');
const { consumeOAuthState } = require('../utils/oauthState');
const { completeGuestOAuth } = require('./guest-oauth');
const { completeAccountOAuth } = require('./platform-auth');
const logger = require('../utils/logger');

const router = express.Router();

function callback(provider) {
  return async (req, res) => {
    try {
      const oauth = await consumeOAuthState(req, res, provider);
      if (!oauth) {
        logger.warn('oauth_state_invalid', { provider, ip: req.ip });
        return res.status(403).type('text/plain').send('This sign-in link is invalid or has expired. Go back and try again.');
      }
      if (oauth.flow === 'account' || oauth.flow === 'link') return await completeAccountOAuth(req, res, oauth);

      const instance = await queryOne(`SELECT * FROM instances WHERE id = $1 AND status = 'active'`, [oauth.instance_id]);
      if (!instance) return res.status(404).type('text/plain').send('Queue not found.');
      return await completeGuestOAuth(req, res, oauth, instance);
    } catch (error) {
      logger.error('oauth_callback_failed', { ...logger.errorFields(error), provider });
      if (!res.headersSent) res.status(500).type('text/plain').send('Could not finish signing in. Go back and try again.');
    }
  };
}

router.get('/google/callback', callback('google'));
router.get('/github/callback', callback('github'));
router.get('/discord/callback', callback('discord'));

module.exports = router;
