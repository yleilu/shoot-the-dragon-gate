import { fillSlots } from './error-texts';
import type { SlotValues } from './error-texts';

/**
 * The hint of each row of demo.md *Disabled controls*, in the order of the spec. `pending` is the seat
 * and card buttons. `movePending` is the controls of the Move DGS popover. `predictionWait` is a control that waits for a predicted change.
 * `<step>` is the label of the quick step. `<label>` and `<value>` are the label and the value of
 * the stepper. `<kind>` and `<player>` of `predictionWait` are the kind and the player of the predicted message. The other slots are the slots of *Error texts*.
 */
export const DISABLED_HINTS = {
  quickStep: '<step> is <amount> DGS, above the max bet of <maxBet> DGS. A larger pot or a larger balance raises the max bet.',
  deadlineLock: 'The turn deadline is 2 s away or less. The next turn enables this control. Pass and Shoot stay enabled.',
  hitCard: 'Adjacent gates draw no hit card. Pick gate ranks that are not adjacent to enable it.',
  nextCards:
    'This table runs the production build, which has no next-card queue. Open the page of the test table to set the next cards.',
  stepper: '<label> stops at <value>, one step outside the values that the lobby accepts. Press the other button of the stepper.',
  openButton: 'An open waits for the reply of the lobby. The reply enables the button. With no reply, the expiry of the open at <expiry> enables it.',
  connecting: 'Connecting to the backend. The first console message enables this control.',
  notReady: 'The table is not ready yet.',
  pending: 'The action of this button waits for its result. The result enables the button.',
  movePending: 'The action of this button waits for its result. The result enables the button.',
  maxUnread: 'The console did not read this balance yet. The first read enables Max.',
  unknownPlayer: 'This browser has no key for <onTurn>. The browser that holds the key can act for this player.',
  unreadableKeys: 'The test keys in this browser are unreadable. Press "Clear keys" in the Test keys panel.',
  predictionWait: 'The chain did not confirm the <kind> of <player> yet. The confirmation enables this control.',
} as const;

/**
 * The hint of the Withdraw option and of the submit button for a seated player (demo.md *Move DGS
 * popover*, **Withdraw of a seated player**). These controls are not disabled, so the hint is not in
 * `DISABLED_HINTS`.
 */
export const SEATED_WITHDRAW_HINT = 'A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw.';

/** The hint of the time readout of the on-turn card in testnet mode (demo.md *On-turn card*, **Readouts**). */
export const TIME_READOUT_HINT =
  'A message reaches the chain some seconds after the press. A Shoot or a Pass close to the turn deadline can get 1302 TurnExpired.';

/**
 * The hint of the time readout of a predicted turn (demo.md *Predictions*, **Predicted turn**). `<kind>` is the kind of
 * the last predicted message that ends a round.
 */
export const ESTIMATED_TIME_HINT =
  'Estimated from the send time of the <kind> plus the turn time. The round start on the chain sets the turn deadline.';

/** The hint of the turn time choice 5 s in testnet mode (demo.md *Open a table form*). */
export const SHORT_TURN_TIME_HINT =
  '5 s is too short in testnet mode. A waiting screen on the on-turn card can leave the next player too little time to act.';

export type DisabledControl = keyof typeof DISABLED_HINTS;

/**
 * The hint of a disabled control, with the current value in each slot.
 *
 * @param control - The control.
 * @param values - The value of each slot of its hint.
 */
export const hintOf = (control: DisabledControl, values: SlotValues = {}): string => fillSlots(DISABLED_HINTS[control], values);
