import { DurableObject } from 'cloudflare:workers';
import type { HelloMessage } from '@stdg/backend-api';
import { BACKEND_VERSION } from './version';

// WIP not final: docs/specs/architecture.md Table object, tracked in M4 — no state copy, no chain reads, no state message and no Timeout yet
/** The table object of one GameTable (architecture.md, *Table object*). */
export class TableObject extends DurableObject<Env> {
  /** Accepts the WebSocket of a browser and sends the hello message. */
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const hello: HelloMessage = { kind: 'hello', version: BACKEND_VERSION };
    server.send(JSON.stringify(hello));

    return new Response(null, { status: 101, webSocket: client });
  }

  /** Runs at the alarm time of the object. */
  override async alarm(): Promise<void> {}
}
// WIP end: docs/specs/architecture.md Table object
