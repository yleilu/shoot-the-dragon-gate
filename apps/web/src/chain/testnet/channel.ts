import type { ActivityReport, ConsoleMessage, HelloMessage, StateMessage } from '@stdg/backend-api';
import type { Timer } from '../clock';
import type { ActivityMonitor } from './activity';

/** The part of a browser `WebSocket` that a channel uses. */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null;
  readonly send: (data: string) => void;
  readonly close: () => void;
}

/** Opens a WebSocket to `url`. */
export type Connect = (url: string) => SocketLike;

/** The WebSocket of the browser, with the handlers of `SocketLike`. */
export const browserConnect: Connect = (url) => {
  const webSocket = new WebSocket(url);
  const socket: SocketLike = {
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => webSocket.send(data),
    close: () => webSocket.close(),
  };
  webSocket.onopen = () => {
    if (socket.onopen !== null) {
      socket.onopen();
    }
  };
  webSocket.onmessage = ({ data }) => {
    if (socket.onmessage !== null) {
      socket.onmessage({ data });
    }
  };
  webSocket.onclose = ({ code, reason }) => {
    if (socket.onclose !== null) {
      socket.onclose({ code, reason });
    }
  };

  return socket;
};

/** A message of the backend on a channel. */
export type BackendMessage = HelloMessage | ConsoleMessage | StateMessage;

const KINDS: ReadonlySet<unknown> = new Set<BackendMessage['kind']>(['hello', 'console', 'state']);

const isBackendMessage = (value: unknown): value is BackendMessage =>
  typeof value === 'object' && value !== null && 'kind' in value && KINDS.has(value.kind);

/**
 * Reads one message of the backend. A text that is no JSON, or JSON of a different kind, gives `null`.
 *
 * @param data - The data of a WebSocket message.
 */
export const parseBackendMessage = (data: unknown): BackendMessage | null => {
  if (typeof data !== 'string') {
    return null;
  }
  try {
    const value: unknown = JSON.parse(data);

    return isBackendMessage(value) ? value : null;
  } catch {
    return null;
  }
};

/**
 * The time from a close of a channel to the next open. A table WebSocket of a table that is not ready
 * closes with 4000 after its state message, so the console opens it again to see the table become
 * ready. A design value of the plan, not of a spec.
 */
export const REOPEN_MS = 10_000;

/**
 * The WebSocket URL of a path of the backend: `http` becomes `ws` and `https` becomes `wss`.
 *
 * @param backendUrl - The URL of the backend.
 * @param path - The path, for example `/console`.
 */
export const socketUrl = (backendUrl: string, path: string): string => {
  const url = new URL(path, backendUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : url.protocol === 'http:' ? 'ws:' : url.protocol;

  return url.toString();
};

export interface ChannelOptions {
  readonly url: string;
  readonly connect: Connect;
  readonly timer: Timer;
  /** Runs at each open, before the first message of the backend. */
  readonly onOpen?: (send: (message: unknown) => void) => void;
  readonly onMessage: (message: BackendMessage) => void;
  /** Runs at each close, before the channel waits `REOPEN_MS` to open again. */
  readonly onClose?: (code: number) => void;
  /**
   * The activity of the page. The channel sends its state after `onOpen` at each open, and each change
   * while the WebSocket is open (`architecture.md`, *Idle connections*). With none, it sends no report.
   */
  readonly activity?: ActivityMonitor;
}

/**
 * Opens a channel to the backend: one WebSocket at a time. After each close, it opens a new
 * WebSocket `REOPEN_MS` later.
 *
 * @param options - The URL, the socket and timer sources and the handlers.
 * @returns The stop of the channel.
 */
export const openChannel = (options: ChannelOptions): (() => void) => {
  const { url, connect, timer, onOpen, onMessage, onClose, activity } = options;
  let stopped = false;
  let socket: SocketLike | null = null;
  // The socket between its open and its close. A change of the activity sends a report only on it.
  let openSocket: SocketLike | null = null;
  let stopWait: (() => void) | null = null;

  const report = (target: SocketLike, state: ActivityReport['state']): void => {
    const message: ActivityReport = { kind: 'activity', state };
    target.send(JSON.stringify(message));
  };
  const unsubscribe =
    activity === undefined
      ? () => {}
      : activity.subscribe((state) => {
          if (openSocket !== null) {
            report(openSocket, state);
          }
        });

  const open = (): void => {
    const current = connect(url);
    socket = current;
    current.onopen = () => {
      if (onOpen !== undefined) {
        onOpen((message) => current.send(JSON.stringify(message)));
      }
      openSocket = current;
      if (activity !== undefined) {
        report(current, activity.state());
      }
    };
    current.onmessage = ({ data }) => {
      const message = parseBackendMessage(data);
      if (message !== null) {
        onMessage(message);
      }
    };
    current.onclose = ({ code }) => {
      openSocket = null;
      if (onClose !== undefined) {
        onClose(code);
      }
      if (stopped) {
        return;
      }
      const stop = timer.every(REOPEN_MS, () => {
        stop();
        stopWait = null;
        open();
      });
      stopWait = stop;
    };
  };
  open();

  return () => {
    stopped = true;
    unsubscribe();
    if (stopWait !== null) {
      stopWait();
    }
    if (socket !== null) {
      socket.close();
    }
  };
};
