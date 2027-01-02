const express = require('express');
const { sendStatusResponse } = require('../utils/statusReport');

const router = express.Router();

router.get('/status', (req, res) => sendStatusResponse(req, res));

module.exports = router;
