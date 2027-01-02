function describeUserAgent(ua) {
  const s = String(ua || '');
  if (!s) return 'Unknown browser';
  let browser = 'Browser';
  if (/Edg\//.test(s)) browser = 'Edge';
  else if (/OPR\//.test(s)) browser = 'Opera';
  else if (/Firefox\//.test(s)) browser = 'Firefox';
  else if (/Chrome\//.test(s)) browser = 'Chrome';
  else if (/Safari\//.test(s)) browser = 'Safari';
  let os = '';
  if (/iPhone|iPad/.test(s)) os = 'iOS';
  else if (/Android/.test(s)) os = 'Android';
  else if (/Windows/.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(s)) os = 'macOS';
  else if (/Linux/.test(s)) os = 'Linux';
  return os ? `${browser} on ${os}` : browser;
}

function mapSessionRow(row, currentSid) {
  const sess = row.sess || {};
  return {
    sid: row.sid,
    current: row.sid === currentSid,
    label: describeUserAgent(sess.userAgent),
    createdAt: sess.createdAt || null,
    lastSeenAt: sess.lastSeenAt || null,
    lastIp: sess.lastIp || null,
    userAgent: sess.userAgent || null,
    expire: row.expire
  };
}

function sortSessions(sessions) {
  return sessions.sort((a, b) => {
    if (a.current) return -1;
    if (b.current) return 1;
    return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
  });
}

module.exports = { mapSessionRow, sortSessions, describeUserAgent };
