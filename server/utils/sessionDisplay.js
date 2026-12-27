function mapSessionRow(row, currentSid) {
  const sess = row.sess || {};
  return {
    sid: row.sid,
    current: row.sid === currentSid,
    createdAt: sess.createdAt || null,
    lastSeenAt: sess.lastSeenAt || null,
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

module.exports = { mapSessionRow, sortSessions };