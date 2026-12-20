import { setupNetwork } from '@msw/cloudflare';

/** The mocked network of the backend tests. Each request with no handler fails (see `setup.ts`). */
export const network = setupNetwork();
