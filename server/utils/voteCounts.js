const { query, queryOne } = require('../db/pool');

/**
 * Net vote score per queue_item_id for an instance.
 * @returns {Promise<Record<string, number>>}
 */
async function loadVoteCountsForInstance(instanceId) {
  const voteCounts = await query(
    `SELECT queue_item_id, COALESCE(SUM(direction), 0)::int AS net
     FROM votes WHERE instance_id = $1 AND queue_item_id IS NOT NULL
     GROUP BY queue_item_id`,
    [instanceId]
  );
  const votes = {};
  for (const row of voteCounts.rows) {
    votes[String(row.queue_item_id)] = row.net;
  }
  return votes;
}

/**
 * Net vote for a single queue row (POST /vote response; avoids full-queue payload).
 * @returns {Promise<number>}
 */
async function loadVoteCountForQueueItem(instanceId, queueItemId) {
  const row = await queryOne(
    `SELECT COALESCE(SUM(direction), 0)::int AS net
     FROM votes WHERE instance_id = $1 AND queue_item_id = $2`,
    [instanceId, queueItemId]
  );
  return row?.net ?? 0;
}

module.exports = {
  loadVoteCountsForInstance,
  loadVoteCountForQueueItem
};
