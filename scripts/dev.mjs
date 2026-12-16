// One command for local development:
//   1. embedded PostgreSQL 18 (port 5433)   2. migrations   3. demo account (if missing)
//   4. API on :4000 (watch mode)            5. frontend on :5173
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'flowly-api');
const children = [];
const color = { db: '\x1b[36m', api: '\x1b[35m', web: '\x1b[32m' };

function run(name, cmd, args, cwd, { waitFor } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: process.env, shell: false });
    children.push(child);
    const prefix = `${color[name] || ''}[${name}]\x1b[0m `;
    const onData = (buf) => {
      const text = buf.toString();
      text.split(/\r?\n/).filter(Boolean).forEach((l) => console.log(prefix + l));
      if (waitFor && text.includes(waitFor)) resolve(child);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      if (waitFor) reject(new Error(`${name} exited with code ${code}`));
      else console.log(`${prefix}exited (${code})`);
    });
    if (!waitFor) resolve(child);
  });
}

function step(label, script, extra = []) {
  console.log(`\x1b[33m[dev]\x1b[0m ${label}`);
  const r = spawnSync(process.execPath, [script, ...extra], { cwd: api, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${label} failed`);
}

function shutdown() {
  for (const c of children.reverse()) {
    try { c.kill('SIGINT'); } catch { /* already gone */ }
  }
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await run('db', process.execPath, ['scripts/dev-db.mjs'], api, { waitFor: 'PostgreSQL ready' });
  step('Running migrations…', 'src/db/migrate.js');
  step('Ensuring demo account…', 'scripts/seed-demo.js', ['--if-missing']);
  await run('api', process.execPath, ['--watch', 'src/server.js'], api, { waitFor: 'listening' });
  await run('web', process.execPath, ['scripts/serve-client.mjs'], root, { waitFor: 'frontend' });
  console.log('\n\x1b[1m✨ Flowly is running → http://localhost:5173\x1b[0m   (demo: demo@flowly.app / Demo1234!)\n');
} catch (err) {
  console.error(`\x1b[31m[dev] ${err.message}\x1b[0m`);
  shutdown();
}
