/**
 * The site's Cloudflare Worker: the entry point named in wrangler.jsonc.
 * All it does is in worker/feed.ts. This file exports the handler and nothing
 * else, because the Workers runtime refuses any other export from an entry
 * module.
 */
import { handleRequest, type Env } from './feed';

export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env),
};
