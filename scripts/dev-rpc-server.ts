/**
 * DEVELOPMENT ONLY. A stand-in for the Supabase API when the Supabase CLI
 * (Docker) is not available but a plain local PostgreSQL is.
 *
 *   DATABASE_URL=postgres://... npm run dev:rpc
 *
 * It answers POST /rest/v1/rpc/<function> the way Supabase does, by calling
 * the same Postgres function as the `anon` role. Point the app at it with
 *   VITE_SUPABASE_URL=http://127.0.0.1:54321  VITE_SUPABASE_ANON_KEY=local-dev
 * It listens on localhost only and does nothing else Supabase does.
 */
import { createServer } from 'node:http';
import { createPgRpc } from './lib/pgRpc';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('Set DATABASE_URL to the local database, e.g. postgres://postgres:postgres@127.0.0.1:5432/pass_tracker');
  process.exit(2);
}
const port = Number(process.env.PORT ?? 54321);
const { rpc } = createPgRpc(databaseUrl);

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const match = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(req.url?.split('?')[0] ?? '');
  if (req.method !== 'POST' || !match) {
    res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Not found' }));
    return;
  }
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    Promise.resolve()
      .then(() => rpc(match[1], body ? JSON.parse(body) : {}))
      .then(
        (result) => {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result ?? null));
        },
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message }));
        },
      );
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Local RPC stand-in listening on http://127.0.0.1:${port} (database functions called as role anon)`);
});
