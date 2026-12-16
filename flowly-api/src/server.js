'use strict';
const env = require('./config/env');
const { createApp } = require('./app');
const { pool } = require('./db/pool');

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`[api] Flowly API listening on port ${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal) {
  console.log(`[api] ${signal} received, shutting down…`);
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
