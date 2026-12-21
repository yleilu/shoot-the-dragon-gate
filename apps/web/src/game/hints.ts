import { fillSlots } from './error-texts';
import type { SlotValues } from './error-texts';

/**
 * The hint of each control that the page disables, in the order of demo.md *Disabled controls*.
 * `<step>` is the label of the quick step. `<label>` and `<value>` are the label and the value of
 * the stepper. The other slots are the slots of *Error texts*.
 */
export const DISABLED_HINTS = {
  quickStep: '<step> is <amount> DGS, above the max bet of <maxBet> DGS. A larger pot or a larger balance raises the max bet.',
  deadlineLock: 'The turn deadline is 2 s away or less. The next turn enables this control. Pass and Shoot stay enabled.',
  hitCard: 'Adjacent gates draw no hit card. Pick gate ranks that are not adjacent to enable it.',
  nextCards:
    'This table runs the production build, which has no next-card queue. Open the page of the test table to set the next cards.',
  stepper: '<label> stops at <value>, one step outside the values that the lobby accepts. Press the other button of the stepper.',
  openButton: 'An open waits for the reply of the lobby. The reply enables the button. With no reply, the expiry of the open at <expiry> enables it.',
  notReady: 'The table is not ready yet.',
} as const;

// WIP not final: docs/specs/demo.md Disabled controls, tracked in M4 — the spec has no disabled state before the first console message
/** The hints of the disabled controls that the spec does not have yet. */
const WIP_HINTS = {
  connecting: 'Connecting to the backend. The first console message enables this control.',
} as const;
// WIP end: docs/specs/demo.md Disabled controls

const ALL_HINTS = { ...DISABLED_HINTS, ...WIP_HINTS };

export type DisabledControl = keyof typeof ALL_HINTS;

/**
 * The hint of a disabled control, with the current value in each slot.
 *
 * @param control - The control.
 * @param values - The value of each slot of its hint.
 */
export const hintOf = (control: DisabledControl, values: SlotValues = {}): string => fillSlots(ALL_HINTS[control], values);
