const express = require('express');
const axios = require('axios');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

const ALLOWED_HOSTS = new Set([
  'i.scdn.co',
  'mosaic.scdn.co',
  'wrapped-images.spotifycdn.com',
  'image-cdn-ak.spotifycdn.com',
  'image-cdn-fa.spotifycdn.com'
]);

function isAllowedAlbumArtUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_HOSTS.has(host)) return true;
  return host.endsWith('.scdn.co') || host.endsWith('.spotifycdn.com');
}

/**
 * Same-origin proxy for Spotify album art so the bigscreen can sample pixels
 * (ColorThief) without CDN CORS blocking.
 */
router.get('/', async (req, res) => {
  const raw = typeof req.query.url === 'string' ? req.query.url : '';
  if (!isAllowedAlbumArtUrl(raw)) {
    return res.status(400).json({ error: 'Invalid album art URL' });
  }

  try {
    const upstream = await axios.get(raw, {
      responseType: 'arraybuffer',
      timeout: 8000,
      headers: { Accept: 'image/*' },
      maxRedirects: 0,
      maxContentLength: 2 * 1024 * 1024,
      maxBodyLength: 2 * 1024 * 1024,
      validateStatus: (s) => s >= 200 && s < 300
    });
    const contentType = String(upstream.headers['content-type'] || 'image/jpeg').split(';')[0];
    if (!contentType.startsWith('image/')) {
      return res.status(502).json({ error: 'Upstream was not an image' });
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(upstream.data));
  } catch (error) {
    logger.warn('album_art_proxy_failed', {
      ...logger.requestFields(req),
      ...logger.errorFields(error)
    });
    res.status(502).json({ error: 'Failed to fetch album art' });
  }
});

module.exports = router;
module.exports.isAllowedAlbumArtUrl = isAllowedAlbumArtUrl;
