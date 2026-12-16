// Local development PostgreSQL (no install/admin needed).
// Runs a real PostgreSQL 18 server from node_modules on port 5433.
// In production the API uses Render PostgreSQL via DATABASE_URL instead.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseDir = path.join(root, '.pgdata');
const port = Number(process.env.DEV_DB_PORT || 5433);

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'flowly',
  password: 'flowly_dev_password',
  port,
  persistent: true,
  // Force UTF-8 regardless of the Windows locale (emoji categories need it).
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: (m) => process.env.DEV_DB_VERBOSE && console.log('[pg]', String(m).trim()),
  onError: (e) => console.error('[dev-db]', String(e).trim()),
});

const fresh = !existsSync(path.join(databaseDir, 'PG_VERSION'));
if (fresh) await pg.initialise();
if (existsSync(path.join(databaseDir, 'postmaster.pid'))) {
  // Left behind by a hard kill; PostgreSQL refuses to start while it exists.
  const { rmSync } = await import('node:fs');
  rmSync(path.join(databaseDir, 'postmaster.pid'));
}
await pg.start();
if (fresh) {
  await pg.createDatabase('flowly');
  await pg.createDatabase('flowly_test');
}
console.log(`[dev-db] PostgreSQL ready on localhost:${port} (database "flowly")`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
