import { Provider } from 'jotai';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/App';
import { browserClock, browserTimer } from '@/chain/clock';
import { parseBlockInterval } from '@/chain/simulated/block-interval';
import { createSimulatedChain } from '@/chain/simulated/chain';
import { installTestHandle } from '@/chain/simulated/test-handle';
import { createTestnetChain } from '@/chain/testnet/connection';
import type { ChainConnection, Mode } from '@/chain/types';
import { parseTon } from '@/game/format';
import { StartFailure } from '@/components/StartFailure';
import { createAppStore } from '@/state/atoms';
import '@/index.css';

const root = document.getElementById('root');

if (root === null) {
  throw new Error('The page has no root element');
}

// The mode: the URL parameter `mode`, else `VITE_STDG_MODE` of the build, else simulated mode.
const search = new URLSearchParams(window.location.search);
const modeOf = (text: string | null | undefined): Mode | null => (text === 'testnet' || text === 'simulated' ? text : null);
const mode: Mode = modeOf(search.get('mode')) ?? modeOf(import.meta.env.VITE_STDG_MODE) ?? 'simulated';

// A test sets a smaller start funding with ?maintainerTon=0.05 for the maintainer wallet and with
// ?playerTon=Carol:0.05 for a player wallet, and the version of the test table with
// ?testTableVersion=0.2.0 (demo.md *Chain connection*), and a test table that is not ready with
// ?testTableReady=0 (demo.md *Table not ready*), and a start that fails with ?startFail=1 (demo.md
// *Page layout*, Start view), and the block interval with ?blockMs= (demo.md *Blocks*, simulated mode only).
const startSimulatedMode = async (): Promise<ChainConnection> => {
  if (search.get('startFail') === '1') {
    throw new Error('The start failure test hook is on');
  }
  const blockMs = parseBlockInterval(search.get('blockMs'));
  const maintainerTonText = search.get('maintainerTon');
  const maintainerTon = maintainerTonText === null ? null : parseTon(maintainerTonText);
  const playerTon = Object.fromEntries(
    search.getAll('playerTon').flatMap((pair) => {
      const [name = '', text = ''] = pair.split(':');
      const ton = parseTon(text);

      return ton === null ? [] : [[name, ton]];
    }),
  );
  const simulated = await createSimulatedChain({
    clock: browserClock,
    timer: browserTimer,
    blockMs,
    maintainerTon: maintainerTon === null ? undefined : maintainerTon,
    playerTon,
    testTableVersion: search.get('testTableVersion') ?? undefined,
    initTestTable: search.get('testTableReady') === '0' ? false : undefined,
  });
  installTestHandle(simulated);

  return simulated;
};

// Testnet mode reaches the backend at `VITE_STDG_BACKEND_URL`, else at the origin of the page. The
// console messages of the backend give the addresses of GameLobby and of the jetton master. Only the
// console build of the local demo holds the fixed test keys (demo.md *Wallets*).
const startTestnetMode = (): Promise<ChainConnection> =>
  createTestnetChain({
    backendUrl: import.meta.env.VITE_STDG_BACKEND_URL ?? window.location.origin,
    clock: browserClock,
    timer: browserTimer,
    storage: window.localStorage,
    localDemo: __STDG_LOCAL_DEMO__ ?? undefined,
  });

const start = async (): Promise<ChainConnection | Error> => {
  if (mode === 'testnet') {
    return startTestnetMode();
  }
  try {
    return await startSimulatedMode();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
};
const started = await start();

if (started instanceof Error) {
  createRoot(root).render(
    <StrictMode>
      <StartFailure error={started} />
    </StrictMode>,
  );
} else {
  const store = createAppStore(started);

  createRoot(root).render(
    <StrictMode>
      <Provider store={store}>
        <App />
      </Provider>
    </StrictMode>,
  );
}
