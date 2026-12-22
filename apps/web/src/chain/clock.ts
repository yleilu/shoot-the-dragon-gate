/** The browser clock, in milliseconds. */
export interface Clock {
  readonly now: () => number;
}

/** Runs a job every `ms` milliseconds, or one time after `ms` milliseconds. Each returns a stop function. */
export interface Timer {
  readonly every: (ms: number, run: () => void) => () => void;
  readonly after: (ms: number, run: () => void) => () => void;
}

/** The clock of the browser. */
export const browserClock: Clock = { now: () => Date.now() };

/** The timer of the browser. */
export const browserTimer: Timer = {
  every: (ms, run) => {
    const id = setInterval(run, ms);

    return () => clearInterval(id);
  },
  after: (ms, run) => {
    const id = setTimeout(run, ms);

    return () => clearTimeout(id);
  },
};
