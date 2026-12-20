import { Provider } from 'jotai';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/App';
import { browserClock, browserTimer } from '@/chain/clock';
import { createSimulatedChain } from '@/chain/simulated/chain';
import { installTestHandle } from '@/chain/simulated/test-handle';
import { parseTon } from '@/game/format';
import { createAppStore } from '@/state/atoms';
import '@/index.css';

const root = document.getElementById('root');

if (root === null) {
  throw new Error('The page has no root element');
}

// A test sets a smaller start funding with ?maintainerTon=0.05 for the maintainer wallet and with
// ?playerTon=Carol:0.05 for a player wallet, and the version of the test table with
// ?testTableVersion=0.2.0 (demo.md *Chain connection*), and a test table that is not ready with
// ?testTableReady=0 (demo.md *Table not ready*).
const search = new URLSearchParams(window.location.search);
const maintainerTonText = search.get('maintainerTon');
const maintainerTon = maintainerTonText === null ? null : parseTon(maintainerTonText);
const playerTon = Object.fromEntries(
  search.getAll('playerTon').flatMap((pair) => {
    const [name = '', text = ''] = pair.split(':');
    const ton = parseTon(text);

    return ton === null ? [] : [[name, ton]];
  }),
);

const chain = await createSimulatedChain({
  clock: browserClock,
  timer: browserTimer,
  maintainerTon: maintainerTon === null ? undefined : maintainerTon,
  playerTon,
  testTableVersion: search.get('testTableVersion') ?? undefined,
  initTestTable: search.get('testTableReady') === '0' ? false : undefined,
});
installTestHandle(chain);
const store = createAppStore(chain);

createRoot(root).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>,
);
