/// <reference types="vite/client" />

/** The build values of the console. */
interface ImportMetaEnv {
  /** The mode of the console: `simulated` or `testnet`. The URL parameter `mode` wins over it. */
  readonly VITE_STDG_MODE?: string;
  /** The URL of the backend in testnet mode. The default is the origin of the page. */
  readonly VITE_STDG_BACKEND_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The values of the console build of the local demo (`vite build --mode demo`), else `null`. */
declare const __STDG_LOCAL_DEMO__: { readonly fixedKeys: readonly string[] } | null;
