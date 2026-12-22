import type { ConsoleHello, ConsoleMessage } from '@stdg/backend-api';
import type { Timer } from '../clock';
import { openChannel, socketUrl } from './channel';
import type { Connect } from './channel';
import type { ActivityMonitor } from './activity';

export interface ConsoleChannelOptions {
  readonly backendUrl: string;
  readonly connect: Connect;
  readonly timer: Timer;
  /** The raw addresses of the 5 test player wallets. */
  readonly addresses: readonly string[];
  /** Gets the backend version of the hello message of each WebSocket. */
  readonly onHello: (version: string) => void;
  readonly onConsole: (message: ConsoleMessage) => void;
  /** Runs at each open of the WebSocket, after the console sent its hello. */
  readonly onOpen?: () => void;
  /** Runs at each close of the WebSocket with its close code, before the channel waits to open again. */
  readonly onClose?: (code: number) => void;
  /** The activity of the page. The activity report of each WebSocket follows the hello. */
  readonly activity?: ActivityMonitor;
}

/**
 * Opens the console channel (`architecture.md`, *Console object*). At each open, the console sends
 * the addresses of its test player wallets as its first message. The backend closes the channel with
 * 4001 when its first read fails. The channel opens again after each close.
 *
 * @param options - The backend URL, the socket and timer sources, the wallet addresses and the handlers.
 * @returns The stop of the channel.
 */
export const openConsoleChannel = (options: ConsoleChannelOptions): (() => void) => {
  const { backendUrl, connect, timer, addresses, onHello, onConsole, onOpen, onClose, activity } = options;
  const hello: ConsoleHello = { kind: 'wallets', addresses };

  return openChannel({
    url: socketUrl(backendUrl, '/console'),
    connect,
    timer,
    onOpen: (send) => {
      send(hello);
      if (onOpen !== undefined) {
        onOpen();
      }
    },
    onMessage: (message) => {
      if (message.kind === 'hello') {
        onHello(message.version);
      } else if (message.kind === 'console') {
        onConsole(message);
      }
    },
    onClose,
    activity,
  });
};
