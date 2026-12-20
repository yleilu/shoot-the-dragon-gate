import { DurableObject } from 'cloudflare:workers';

// WIP not final: docs/specs/architecture.md Wallet object, tracked in M4 — stub: no seqno read, no signing and no send yet
/** The wallet object of the maintainer wallet (architecture.md, *Wallet object*). */
export class WalletObject extends DurableObject<Env> {}
// WIP end: docs/specs/architecture.md Wallet object
