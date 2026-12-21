export type Choice = 'high' | 'low';

/** The state of the maintainer. `lost contact` is a state of testnet mode only (demo.md *Maintainer status*). */
// WIP not final: docs/specs/demo.md Maintainer status, tracked in M4 — the state connecting before the first console message is not a state of the spec
export type MaintainerState = 'ok' | 'low' | 'too low' | 'lost contact' | 'connecting';
// WIP end: docs/specs/demo.md Maintainer status
