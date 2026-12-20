export type Choice = 'high' | 'low';

/** The state of the maintainer. `lost contact` is a state of testnet mode only (demo.md *Maintainer status*). */
export type MaintainerState = 'ok' | 'low' | 'too low' | 'lost contact';
