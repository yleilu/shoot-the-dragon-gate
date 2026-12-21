import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// The mode `demo` is the console build of the local demo (demo.md *Local demo*). Only this build holds
// the fixed test keys of the sandbox toncenter adapter (demo.md *Wallets*). It goes to its own folder,
// so a build of the full-stack test or of the browser tests does not replace it while the demo runs.
const DEMO = 'demo';
const DEMO_OUT_DIR = 'dist-demo';
const FIXED_KEYS_FILE = new URL('../../packages/sandbox-toncenter/test-keys.json', import.meta.url);

interface FixedKeyFile {
  readonly wallets: readonly { readonly secretKey: string }[];
}

const localDemo = (): { readonly fixedKeys: readonly string[] } => {
  const { wallets }: FixedKeyFile = JSON.parse(readFileSync(FIXED_KEYS_FILE, 'utf8'));

  return { fixedKeys: wallets.map(({ secretKey }) => secretKey) };
};

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    nodePolyfills({ include: [], globals: { Buffer: true, process: true } }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: { __STDG_LOCAL_DEMO__: JSON.stringify(mode === DEMO ? localDemo() : null) },
  build: mode === DEMO ? { outDir: DEMO_OUT_DIR } : {},
}));
