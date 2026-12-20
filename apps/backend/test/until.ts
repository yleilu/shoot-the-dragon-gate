// The longest wait for a condition: a few requests to the fake TON API, inside the 5 s test timeout of vitest.
const CONDITION_LIMIT_MS = 4_000;
const CONDITION_CHECK_MS = 20;

/**
 * Waits until `condition` holds. It uses the real `setTimeout`, so the fake clock does not move
 * (`vi.waitFor` moves the fake clock at each check).
 *
 * @param condition - The condition. It can be async.
 */
export const until = async (condition: () => boolean | Promise<boolean>): Promise<void> => {
  const startedAt = performance.now();
  while (!(await condition())) {
    if (performance.now() - startedAt > CONDITION_LIMIT_MS) {
      throw new Error(`The condition did not hold in ${CONDITION_LIMIT_MS} ms`);
    }

    await new Promise((resolve) => setTimeout(resolve, CONDITION_CHECK_MS));
  }
};
