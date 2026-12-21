import { nowMs } from './clock';

// The request budget of one Durable Object (architecture.md, *TON HTTP API*, *Request rate*). toncenter
// allows 10 requests each second for one API key. Each object gets a fixed part of that limit for each
// 1 s step, so the sum of the parts stays at or below the limit in each step.

/** The length of one budget step. */
export const STEP_MS = 1_000;

/** A request that the budget of its object refused in this step. The client sent nothing. */
export class BudgetSpentError extends Error {
  constructor() {
    super('The request budget of this step is spent');
    this.name = 'BudgetSpentError';
  }
}

const stepOf = (ms: number): number => Math.floor(ms / STEP_MS);

/**
 * The start of the budget step after the step of a time.
 *
 * @param ms - The time, in Unix milliseconds.
 */
export const nextStepAt = (ms: number): number => (stepOf(ms) + 1) * STEP_MS;

/** Counts the requests of one object in the current 1 s step of the clock. */
export class RequestBudget {
  private readonly perStep: number;
  private step = Number.NaN;
  private used = 0;
  private refused = false;

  /** @param perStep - The most requests in one step. */
  constructor(perStep: number) {
    this.perStep = perStep;
  }

  private sync(): void {
    const step = stepOf(nowMs());
    if (step !== this.step) {
      this.step = step;
      this.used = 0;
      this.refused = false;
    }
  }

  /**
   * Counts one request. A paced request throws `BudgetSpentError` when the step has no request left.
   *
   * @param paced - False for a request that the budget counts and never refuses.
   */
  take(paced: boolean): void {
    this.sync();
    if (paced && this.used >= this.perStep) {
      this.refused = true;
      throw new BudgetSpentError();
    }

    this.used += 1;
  }

  /** True when the current step has a request left. */
  hasRoom(): boolean {
    this.sync();

    return this.used < this.perStep;
  }

  /** The start of the next step when the budget refused a request in this step, else null. */
  retryAt(): number | null {
    this.sync();

    return this.refused ? (this.step + 1) * STEP_MS : null;
  }
}
