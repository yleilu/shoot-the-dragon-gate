import { DurableObject } from 'cloudflare:workers';

// WIP not final: docs/specs/architecture.md Console object, tracked in M4 — stub: no console channel, no hello message and no chain reads yet
/** The console object of the testnet console (architecture.md, *Console object*). */
export class ConsoleObject extends DurableObject<Env> {
  /** Answers each request with 501 until the console channel exists. */
  override async fetch(): Promise<Response> {
    return new Response('The console channel is not ready', { status: 501 });
  }
}
// WIP end: docs/specs/architecture.md Console object
