import pg from 'pg';
import type { RpcCaller } from '../../src/data/api';

/**
 * Calls the app's Postgres functions directly over a database connection,
 * as the `anon` role, i.e. with exactly the rights the browser has through
 * the Supabase API. For scripts and tests on a developer machine only.
 */
export function createPgRpc(connectionString: string): { rpc: RpcCaller; end: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString, options: '-c role=anon', max: 2 });
  const identifier = /^[a-z_]+$/;

  const rpc: RpcCaller = async (fn, args) => {
    const names = Object.keys(args);
    if (!identifier.test(fn) || !names.every((n) => identifier.test(n))) {
      throw new Error(`Refusing to call "${fn}": unexpected function or argument name`);
    }
    const params = names.map((name, i) => `${name} => $${i + 1}`).join(', ');
    const result = await pool.query(`select public.${fn}(${params}) as result`, Object.values(args));
    const value: unknown = result.rows[0]?.result;
    return value === '' ? null : value; // functions returning void come back as ''
  };

  return { rpc, end: () => pool.end() };
}
