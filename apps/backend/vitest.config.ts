import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Fixed test values. They open no real account and hold no real funds.
const TEST_MAINTAINER_SECRET_KEY =
  '0101010101010101010101010101010101010101010101010101010101010101' +
  'a4a0b9d0f0e6c6ab4e1c1b2f7bbcdc5c63ea7b16efa3a3f1e9fd8b6f0e5f1f4f';
const TEST_LOBBY_ADDRESS = '0:3333333333333333333333333333333333333333333333333333333333333333';
const TEST_JETTON_MASTER_ADDRESS = '0:4444444444444444444444444444444444444444444444444444444444444444';

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          TONCENTER_API_KEY: 'test-key',
          MAINTAINER_SECRET_KEY: TEST_MAINTAINER_SECRET_KEY,
          TON_API_URL: 'https://toncenter.test/api/v3',
          LOBBY_ADDRESS: TEST_LOBBY_ADDRESS,
          JETTON_MASTER_ADDRESS: TEST_JETTON_MASTER_ADDRESS
        }
      }
    })
  ],
  test: {
    setupFiles: ['./test/setup.ts']
  }
});
