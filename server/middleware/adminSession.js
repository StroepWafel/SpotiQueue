function requireAdminSession(req, res, next) {
  if (!req.session || req.session.adminAuthenticated !== true) {
    return res.status(401).json({ error: 'Unauthorized', authenticated: false });
  }
  if (req.instanceId && req.session.adminInstanceId && req.session.adminInstanceId !== req.instanceId) {
    return res.status(401).json({ error: 'Unauthorized', authenticated: false });
  }
  return next();
}

module.exports = { requireAdminSession };