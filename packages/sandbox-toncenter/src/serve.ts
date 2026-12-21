import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TEST_KEYS } from './keys';
import { startSandboxToncenter } from './toncenter';

// The start command of the adapter for the `webServer` list of `apps/web/playwright.fullstack.config.ts`.
// It seeds the chain, then writes two git-ignored files for the later servers of that list:
// - `apps/backend/.env.fullstack`: the bindings of `cf dev --mode fullstack`.
// - `apps/web/.env.fullstack`: the GameLobby and jetton master addresses of `vite build --mode fullstack`.

const port = Number(process.env.SANDBOX_TONCENTER_PORT);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error('Set SANDBOX_TONCENTER_PORT to the port of the adapter');
}

const repoFile = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const dotenv = (values: Readonly<Record<string, string>>): string =>
  Object.entries(values)
    .map(([name, value]) => `${name}=${value}\n`)
    .join('');

const adapter = await startSandboxToncenter({ port, keys: TEST_KEYS, maintainerSecretKey: TEST_KEYS.maintainerSecretKey });
writeFileSync(
  repoFile('apps/backend/.env.fullstack'),
  dotenv({
    TON_API_URL: adapter.url,
    // A fixed test value. The adapter reads no API key.
    TONCENTER_API_KEY: 'sandbox',
    MAINTAINER_SECRET_KEY: TEST_KEYS.maintainerSecretKey,
    LOBBY_ADDRESS: adapter.lobbyAddress,
    JETTON_MASTER_ADDRESS: adapter.jettonMasterAddress,
  }),
);
writeFileSync(
  repoFile('apps/web/.env.fullstack'),
  dotenv({ VITE_STDG_LOBBY_ADDRESS: adapter.lobbyAddress, VITE_STDG_JETTON_MASTER_ADDRESS: adapter.jettonMasterAddress }),
);
console.log('The sandbox toncenter adapter serves %s', adapter.url);
