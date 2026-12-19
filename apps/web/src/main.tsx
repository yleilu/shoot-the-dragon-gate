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

// A test sets a smaller maintainer start funding with ?maintainerTon= (demo.md *Chain connection*).
const maintainerTonText = new URLSearchParams(window.location.search).get('maintainerTon');
const maintainerTon = maintainerTonText === null ? null : parseTon(maintainerTonText);

const chain = await createSimulatedChain({
  clock: browserClock,
  timer: browserTimer,
  maintainerTon: maintainerTon === null ? undefined : maintainerTon,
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
