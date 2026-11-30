import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createDatabase, createRepository } from './database.js';
import { createHandler } from './app.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const databasePath = process.env.DATABASE_PATH || join(root, 'data', 'family-tree.db');
const db = createDatabase(databasePath);
const server = createServer(createHandler({ repo: createRepository(db), publicDir: join(root, 'public') }));

server.listen(port, host, () => {
  console.log(`Древо запущено: http://127.0.0.1:${port}`);
});

function shutdown() {
  const force = setTimeout(() => { db.close(); process.exit(0); }, 5000);
  force.unref();
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
