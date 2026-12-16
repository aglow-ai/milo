import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createMiloServer } from './bootstrap.js';

const PORT = Number(process.env.MILO_PORT ?? process.env.PORT ?? 3847);
const HOST = process.env.MILO_HOST ?? '127.0.0.1';
const DB_PATH = process.env.MILO_DB_PATH ?? resolve(process.cwd(), '../../data/milo.db');

const ctx = createMiloServer({ dbPath: DB_PATH, serveWebDist: true });
ctx.scheduler.start(15_000);

const server = serve(
  {
    fetch: ctx.app.fetch,
    port: PORT,
    hostname: HOST,
  },
  (info) => {
    console.log(`[Milo Server] Listening on http://${info.address}:${info.port}`);
    console.log(`[Milo Server] SQLite database: ${DB_PATH}`);
  },
);

function shutdown() {
  console.log('\n[Milo Server] Shutting down gracefully...');
  ctx.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
