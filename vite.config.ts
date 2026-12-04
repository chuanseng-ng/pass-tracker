/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Writes dist/feed-config.json when building: the Supabase address and anon
 * key the site was built with, for the calendar feed Worker to read
 * (worker/index.ts). Both are public and already inside the app's JavaScript.
 * This is what lets the Worker run with nothing set on Cloudflare.
 */
function feedConfig(): Plugin {
  let env: Record<string, unknown> = {};
  return {
    name: 'pass-tracker-feed-config',
    apply: 'build',
    configResolved(config) {
      env = config.env;
    },
    generateBundle() {
      const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
      this.emitFile({
        type: 'asset',
        fileName: 'feed-config.json',
        source: `${JSON.stringify({ supabaseUrl: text(env.VITE_SUPABASE_URL), supabaseAnonKey: text(env.VITE_SUPABASE_ANON_KEY) })}\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), feedConfig()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'tests/**/*.test.ts', 'worker/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
});
