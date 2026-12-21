import { expect, type Locator, type Page } from '@playwright/test';

/** The text of the hint `pending` (demo.md *Disabled controls*). */
export const PENDING_HINT = 'The action of this button waits for its result. The result enables the button.';

/** The spinner of a pending control (demo.md *Reactions*, **Pending actions**). */
export const spinnerOf = (scope: Locator): Locator => scope.locator('[data-slot="spinner"]');

let recorders = 0;

/** One state of a control while a recorder watches the page. */
export interface ControlState {
  /** The text of the reaction of the control. */
  readonly result: string;
  readonly spinner: boolean;
  readonly disabled: boolean;
  /** The text of the hint that shows, or `null`. */
  readonly tooltip: string | null;
  /** True when the open log has a row with a spinner. */
  readonly openLogSpinner: boolean;
}

/** The control that a recorder watches: the selector of its area, the name of its button and the test id of its reaction. */
export interface WatchedControl {
  readonly area: string;
  readonly button: string;
  readonly result: string;
}

/**
 * Records each state of a control after each change of the page, through a `MutationObserver`. In
 * simulated mode, the chain applies a message in its send, so a pending state is short. The record
 * keeps each state that the page showed, also a short one. The recorder writes nothing to
 * `window.__stdgSim`.
 *
 * @param page - The page of the test.
 * @param control - The control to watch.
 * @returns A function that gives the states so far, in the order of the changes.
 */
export const recordStates = async (page: Page, control: WatchedControl): Promise<() => readonly ControlState[]> => {
  const states: ControlState[] = [];
  // A page takes each name of an exposed function one time only.
  recorders += 1;
  const name = `recordControlState${recorders}`;
  await page.exposeFunction(name, (state: ControlState) => {
    states.push(state);
  });
  await page.evaluate(({ area, button, result, name: recorder }) => {
    const record = (window as unknown as Record<string, (state: unknown) => void>)[recorder];
    if (record === undefined) {
      throw new Error(`The page has no function ${recorder}`);
    }
    const read = (): void => {
      const scope = document.querySelector(area);
      const target = scope === null ? undefined : [...scope.querySelectorAll('button')].find((element) => element.textContent?.trim() === button);
      const tooltip = document.querySelector('[role="tooltip"]');
      record({
        result: document.querySelector(`[data-testid="${result}"]`)?.textContent ?? '',
        spinner: target !== undefined && target.querySelector('[data-slot="spinner"]') !== null,
        disabled: target !== undefined && target.disabled,
        tooltip: tooltip === null ? null : tooltip.textContent,
        openLogSpinner: document.querySelector('[data-testid="open-log"] [data-slot="spinner"]') !== null,
      });
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  }, { ...control, name });

  return () => states;
};

/** Waits until the last recorded state shows a reaction that is not "sending". */
export const waitForResult = async (states: () => readonly ControlState[]): Promise<void> => {
  await expect.poll(() => states().at(-1)?.result ?? '').not.toMatch(/^(sending)?$/);
};

/**
 * Checks a control that the console disables while it is pending: the press shows the spinner, the
 * control is disabled and its hint shows. Then it waits for the result.
 *
 * @param page - The page of the test.
 * @param control - The pending control.
 * @param hint - The hint of the pending control.
 */
export const expectPending = async (page: Page, control: Locator, hint: string): Promise<void> => {
  await expect(spinnerOf(control)).toBeVisible();
  await expect(control).toBeDisabled();
  await control.locator('xpath=ancestor::*[@data-hint][1]').hover();
  await expect(page.getByRole('tooltip')).toHaveText(hint);
  await page.mouse.move(0, 0);
};

/** Checks that a control is enabled again and shows no spinner. */
export const expectSettled = async (control: Locator): Promise<void> => {
  await expect(control).toBeEnabled();
  await expect(spinnerOf(control)).toHaveCount(0);
};
