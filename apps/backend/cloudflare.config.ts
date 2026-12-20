import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

const WORKER_NAME = 'stdg-backend';

export default defineConfig({
  worker: {
    name: WORKER_NAME,
    // The latest date that the workerd of cf 1.2.0 supports (workerd 1.20261216).
    compatibilityDate: '2026-12-16',
    entrypoint,
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true }
    },
    exports: {
      TableObject: exports.durableObject({ storage: 'sqlite' }),
      WalletObject: exports.durableObject({ storage: 'sqlite' }),
      ConsoleObject: exports.durableObject({ storage: 'sqlite' })
    },
    env: {
      TABLES: bindings.durableObject({ worker: WORKER_NAME, exportName: 'TableObject' }),
      WALLET: bindings.durableObject({ worker: WORKER_NAME, exportName: 'WalletObject' }),
      CONSOLE: bindings.durableObject({ worker: WORKER_NAME, exportName: 'ConsoleObject' }),
      // Workers secrets (architecture.md, *TON HTTP API* and *Maintainer key*). No value is in the repo.
      TONCENTER_API_KEY: bindings.secret(),
      MAINTAINER_SECRET_KEY: bindings.secret(),
      TON_API_URL: bindings.text('https://testnet.toncenter.com/api/v3'),
      // WIP not final: docs/specs/architecture.md Console object, tracked in M4 — no testnet address of GameLobby and of the jetton master yet
      LOBBY_ADDRESS: bindings.text(''),
      JETTON_MASTER_ADDRESS: bindings.text('')
      // WIP end: docs/specs/architecture.md Console object
    }
  }
});
