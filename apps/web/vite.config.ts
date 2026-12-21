import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// index.html reads %VITE_STDG_MODE%. An unset variable gets an empty default, so that the build is quiet.
// The start script of index.html and main.tsx read an empty mode as no build mode (simulated mode).
process.env.VITE_STDG_MODE ??= '';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    nodePolyfills({ include: [], globals: { Buffer: true, process: true } }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
});
