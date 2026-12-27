/**
 * Instance-scoped Postgres helpers for legacy route migration.
 */
const { queryOne, query, queryMany } = require('./pool');

function scoped(instanceId) {
  if (!instanceId) throw new Error('instanceId required');
  return {
    getFingerprint(id) {
      return queryOne('SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2', [instanceId, id]);
    },
    insertFingerprint(row) {
      return query(
        `INSERT INTO fingerprints (instance_id, id, first_seen, last_queue_attempt, cooldown_expires, status, username)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [instanceId, row.id, row.first_seen, row.last_queue_attempt, row.cooldown_expires, row.status, row.username]
      );
    },
    updateFingerprint(id, fields) {
      const sets = [];
      const vals = [instanceId, id];
      let i = 3;
      for (const [key, value] of Object.entries(fields)) {
        sets.push(`${key} = $${i++}`);
        vals.push(value);
      }
      return query(`UPDATE fingerprints SET ${sets.join(', ')} WHERE instance_id = $1 AND id = $2`, vals);
    },
    queryMany(sql, params = []) {
      return queryMany(sql, [instanceId, ...params]);
    }
  };
}

module.exports = { scoped };