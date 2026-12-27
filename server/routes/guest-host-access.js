const express = require('express');
const { resolveAdminAuth } = require('../middleware/adminSession');

const router = express.Router({ mergeParams: true });

/** Guest queue chip: show admin link when this browser has host access. */
router.get('/host-access', async (req, res) => {
  try {
    const auth = await resolveAdminAuth(req);
    if (!auth.authenticated) {
      return res.json({ is_host: false });
    }
    const slug = req.instanceSlug;
    res.json({
      is_host: true,
      auth_method: auth.authMethod,
      admin_url: `/${slug}/admin`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;