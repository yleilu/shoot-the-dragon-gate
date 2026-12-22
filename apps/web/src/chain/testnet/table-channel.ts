import type { StateMessage } from '@stdg/backend-api';
import type { Timer } from '../clock';
import { openChannel, socketUrl } from './channel';
import type { Connect } from './channel';
import type { ActivityMonitor } from './activity';

export interface TableChannelOptions {
  readonly backendUrl: string;
  readonly connect: Connect;
  readonly timer: Timer;
  /** The raw address of the table. */
  readonly table: string;
  /** Gets the backend version of the hello message of each WebSocket. */
  readonly onHello: (version: string) => void;
  readonly onState: (message: StateMessage) => void;
  /** Runs at each open of the WebSocket, before its activity report. */
  readonly onOpen?: () => void;
  /** Gets the close code of each WebSocket. */
  readonly onClose: (code: number) => void;
  /** The activity of the page, for the activity report of each WebSocket. */
  readonly activity?: ActivityMonitor;
}

/**
 * Opens the WebSocket of one table (`architecture.md`, *Table object*). The backend closes it with
 * 4000 after the state of a table that is not ready, and with 4001 after a failed read. After each
 * close, the channel opens again `REOPEN_MS` later.
 *
 * @param options - The backend URL, the socket and timer sources, the table and the handlers.
 * @returns The stop of the channel.
 */
export const openTableChannel = (options: TableChannelOptions): (() => void) => {
  const { backendUrl, connect, timer, table, onHello, onState, onOpen, onClose, activity } = options;

  return openChannel({
    url: socketUrl(backendUrl, `/tables/${encodeURIComponent(table)}`),
    connect,
    timer,
    onOpen,
    onMessage: (message) => {
      if (message.kind === 'hello') {
        onHello(message.version);
      } else if (message.kind === 'state') {
        onState(message);
      }
    },
    onClose,
    activity,
  });
};
