const helmet = require('helmet');

/**
 * Helmet and CSP for the API and SPA shells. CSP allows Spotify CDN images,
 * OAuth provider avatars and the fonts used by the maintenance page.
 * @param {{ dev?: boolean }} [options] dev adds the Vite HMR websocket.
 */
function securityHeadersMiddleware({ dev = false } = {}) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        scriptSrcElem: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://i.scdn.co',
          'https://*.scdn.co',
          'https://*.spotifycdn.com',
          'https://*.googleusercontent.com',
          'https://avatars.githubusercontent.com',
          'https://cdn.discordapp.com'
        ],
        connectSrc: dev ? ["'self'", 'ws:', 'wss:'] : ["'self'"],
        frameSrc: ["'none'"],
        childSrc: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  });
}

module.exports = { securityHeadersMiddleware };
