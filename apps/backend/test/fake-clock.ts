import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { vi } from 'vitest';

// The most alarms that one advance runs. More shows an alarm that sets itself again at a due time
// with no end. Provisional, not measured.
const MAX_ALARM_RUNS = 1000;

/**
 * A start time for the fake clock: 2100-01-01 00:00 UTC. workerd fires an alarm at once in real time
 * when its time is before the real clock. So a fake time must stay after the real time, or an alarm
 * fires with no `advanceTo`.
 */
export const FAKE_START_MS = 4_102_444_800_000;

/**
 * Starts the fake clock at `startMs`. Only `Date` is fake, so `setTimeout`, `fetch` and the
 * WebSockets keep real timers. The Durable Objects of the main Worker run in the isolate of the
 * tests, so the fake clock also sets `Date.now()` in the object code. Start at `FAKE_START_MS` or later.
 *
 * @param startMs - The start time, in Unix milliseconds.
 */
export const useFakeClock = (startMs: number): void => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(startMs);
};

const runDueAlarms = async (ms: number, stubs: readonly DurableObjectStub[]): Promise<number> => {
  const due = await Promise.all(
    stubs.map(async (stub) => {
      const alarm = await runInDurableObject(stub, (_, state) => state.storage.getAlarm());

      return alarm !== null && alarm <= ms ? stub : null;
    })
  );
  const ran = await Promise.all(
    due.filter((stub) => stub !== null).map((stub) => runDurableObjectAlarm(stub))
  );

  return ran.filter(Boolean).length;
};

/**
 * Sets the fake clock to `ms`, then runs each due alarm of the stubs until no stub has a due alarm.
 * Fake time fires no alarm by itself.
 *
 * @param ms - The new time, in Unix milliseconds.
 * @param stubs - The objects whose alarms the advance runs.
 * @returns The number of alarms that ran.
 */
export const advanceTo = async (ms: number, stubs: readonly DurableObjectStub[]): Promise<number> => {
  vi.setSystemTime(ms);
  let total = 0;
  for (let runs = await runDueAlarms(ms, stubs); runs > 0; runs = await runDueAlarms(ms, stubs)) {
    total += runs;
    if (total > MAX_ALARM_RUNS) {
      throw new Error(`More than ${MAX_ALARM_RUNS} alarms ran in one advance`);
    }
  }

  return total;
};

/**
 * Moves the fake clock forward by `deltaMs`, and runs each due alarm (see `advanceTo`).
 *
 * @param deltaMs - The step, in milliseconds.
 * @param stubs - The objects whose alarms the advance runs.
 * @returns The number of alarms that ran.
 */
export const advanceBy = (deltaMs: number, stubs: readonly DurableObjectStub[]): Promise<number> =>
  advanceTo(Date.now() + deltaMs, stubs);

/**
 * Makes `scheduler.wait` return at once and move the fake clock by the wait plus `extraMs`. So a test
 * of a wait after a 429 answer runs with no real wait. Call `vi.restoreAllMocks()` at the test end.
 *
 * @param extraMs - A time that each wait adds, for example a slow answer after the wait.
 * @returns The length of each wait, in the order of the waits.
 */
export const useInstantWaits = (extraMs = 0): number[] => {
  const waits: number[] = [];
  vi.spyOn(scheduler, 'wait').mockImplementation(async (ms: number) => {
    waits.push(ms);
    vi.setSystemTime(Date.now() + ms + extraMs);
  });

  return waits;
};
