const { Pool } = require('pg');
const logger = require('../utils/logger');

let pool = null;

function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured');
    }
    pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });
    pool.on('error', (err) => {
      logger.error('postgres_pool_error', logger.errorFields(err));
    });
  }
  return pool;
}

async function query(text, params) {
  return getPool().query(text, params);
}

async function queryOne(text, params) {
  const result = await query(text, params);
  return result.rows[0] || null;
}

async function queryMany(text, params) {
  const result = await query(text, params);
  return result.rows;
}

module.exports = { getPool, query, queryOne, queryMany };