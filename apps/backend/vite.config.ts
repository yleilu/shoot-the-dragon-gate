import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, loadEnv } from 'vite';
import type { CloudflareConfig } from '@cloudflare/vite-plugin';

// `cf dev` runs the Worker in workerd through this Vite plugin, with no remote binding.
//
// The mode `fullstack` is the local backend of the full-stack browser test (apps/web/e2e-fullstack).
// It starts each run with empty Durable Object storage. Its values come from `.env.fullstack`, which the
// sandbox toncenter adapter writes. The plugin gives a local value only to a secret binding, so this
// config also sets the text bindings from that file.
const FULLSTACK = 'fullstack';
const TEXT_BINDINGS = ['TON_API_URL', 'LOBBY_ADDRESS', 'JETTON_MASTER_ADDRESS'] as const;

const withTextBindings =
  (values: Readonly<Record<string, string>>) =>
  (loaded: CloudflareConfig): CloudflareConfig => ({
    ...loaded,
    worker: {
      ...loaded.worker,
      env: {
        ...loaded.worker.env,
        ...Object.fromEntries(
          TEXT_BINDINGS.map((name) => {
            const value = values[name];
            if (value === undefined) {
              throw new Error(`.env.${FULLSTACK} has no ${name}`);
            }

            return [name, { type: 'text', value }];
          })
        )
      }
    }
  });

export default defineConfig(({ mode }) => ({
  // The dev server of Vite answers CORS for localhost origins before the Worker runs. In the full-stack test
  // that hides a Worker with no CORS headers. The Worker must send its own, as the deployed Worker does.
  //
  // The full-stack test and the local demo run at the same time, each with its own adapter, and each
  // adapter writes `.env.fullstack`. Vite restarts a dev server when its env file changes, and the
  // restart gives the backend the bindings of the other run. So the mode `fullstack` watches no file:
  // the backend keeps the bindings of its start.
  server: { cors: false, ...(mode === FULLSTACK ? { watch: null } : {}) },
  plugins: [
    mode === FULLSTACK
      ? cloudflare({ remoteBindings: false, persistState: false, config: withTextBindings(loadEnv(mode, import.meta.dirname, '')) })
      : cloudflare({ remoteBindings: false })
  ]
}));
