// Runs once: migrate the test database and wipe data from previous runs.
const path = require('node:path');

module.exports = async () => {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env.test'), override: true, quiet: true });
  const { migrate } = require('../src/db/migrate');
  const { pool } = require('../src/db/pool');
  await migrate({ log: () => {} });
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
  await pool.end();
};
