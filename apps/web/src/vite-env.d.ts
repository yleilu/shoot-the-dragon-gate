/// <reference types="vite/client" />

/** The build values of the console. */
interface ImportMetaEnv {
  /** The mode of the console: `simulated` or `testnet`. The URL parameter `mode` wins over it. */
  readonly VITE_STDG_MODE?: string;
  /** The URL of the backend in testnet mode. The default is the origin of the page. */
  readonly VITE_STDG_BACKEND_URL?: string;
  /** The address of GameLobby in testnet mode, for the open of a table. */
  readonly VITE_STDG_LOBBY_ADDRESS?: string;
  /** The address of the jetton master of DGS in testnet mode, for the Deposit. */
  readonly VITE_STDG_JETTON_MASTER_ADDRESS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
