import { createClient } from '@supabase/supabase-js';
import type { DataApi, RpcCaller } from './api';
import { createLocalAdapter } from './localAdapter';
import { createRpcAdapter } from './rpcAdapter';

export type { DataApi } from './api';

export type Backend = 'supabase' | 'local' | 'none';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Which backend this build talks to:
 *   - Supabase when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set;
 *   - otherwise, in `npm run dev` only, this browser's localStorage;
 *   - a production build with no Supabase settings has no backend and says so,
 *     rather than quietly keeping a group's data on one phone.
 */
export const backend: Backend = url && anonKey ? 'supabase' : import.meta.env.DEV ? 'local' : 'none';

function supabaseRpc(): RpcCaller {
  const client = createClient(url!, anonKey!, { auth: { persistSession: false } });
  return async (fn, args) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
}

function noBackend(): DataApi {
  const fail = () =>
    Promise.reject(new Error('This build has no backend configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'));
  return new Proxy({} as DataApi, { get: () => fail });
}

export const api: DataApi =
  backend === 'supabase'
    ? createRpcAdapter(supabaseRpc())
    : backend === 'local'
      ? createLocalAdapter(window.localStorage)
      : noBackend();
