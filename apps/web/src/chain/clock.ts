/** The browser clock, in milliseconds. */
export interface Clock {
  readonly now: () => number;
}

/** Runs a job every `ms` milliseconds. Returns a stop function. */
export interface Timer {
  readonly every: (ms: number, run: () => void) => () => void;
}

/** The clock of the browser. */
export const browserClock: Clock = { now: () => Date.now() };

/** The timer of the browser. */
export const browserTimer: Timer = {
  every: (ms, run) => {
    const id = setInterval(run, ms);

    return () => clearInterval(id);
  },
};
