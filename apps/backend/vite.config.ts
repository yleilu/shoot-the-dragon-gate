import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// `cf dev` runs the Worker in workerd through this Vite plugin. The mode `fullstack` is the local
// backend of the full-stack browser test: it starts each run with empty Durable Object storage.
export default defineConfig(({ mode }) => ({
  plugins: [cloudflare({ remoteBindings: false, persistState: mode !== 'fullstack' })]
}));
