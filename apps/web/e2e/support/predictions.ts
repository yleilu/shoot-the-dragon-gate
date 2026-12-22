import type { Page } from '@playwright/test';
import type { PredictionField, SeatMessage, StateMessage } from '@stdg/backend-api';
import { TABLE_A, consoleMessage, predictionField, stateMessage, tableState } from '../../src/chain/testnet/fake-messages';
import { START_TIME } from './console';
import { installFakeBackend, openTestnetConsole } from './fake-backend';
import type { FakeBackend } from './fake-backend';
import { playerRow } from './table';
import { expect } from './test';

export const START_MS = START_TIME.getTime();

/** The raw addresses of Alice, Bob and Carol, the first 3 test wallets. */
export interface Three {
  readonly alice: string;
  readonly bob: string;
  readonly carol: string;
}

/** A seat message of a paid seat with no skip and no Timeout. */
export const seatOf = (player: string, seatKey: number, overrides: Partial<SeatMessage> = {}): SeatMessage => ({
  seatKey,
  player,
  paid: true,
  pendingSkip: false,
  timeoutCount: 0,
  ...overrides,
});

/** The state message of the confirmed copy of `seatThree`: the turn of Alice, with the deadline 30 s after the start. */
export const threeSeatedState = ({ alice, bob, carol }: Three, overrides: Partial<StateMessage> = {}): StateMessage =>
  stateMessage({
    config: { blind: '1000000000', turnTime: 30, deckCount: 1, minPlayers: 2, maxSeats: 3 },
    table: tableState({
      seats: [seatOf(alice, 1), seatOf(bob, 2), seatOf(carol, 3)],
      balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
      pot: '3000000000',
      turn: { seatKey: 1, player: alice, gate1: 3, gate2: 9, deadline: START_MS + 30_000 },
    }),
    ...overrides,
  });

/** The prediction of a Timeout of Alice, sent at `sentAt` ms: Alice has 1 Timeout and the turn of Bob. */
export const timeoutOfAlice = ({ alice, bob, carol }: Three, sentAt: number): PredictionField =>
  predictionField({
    table: {
      seats: [seatOf(alice, 1, { timeoutCount: 1 }), seatOf(bob, 2), seatOf(carol, 3)],
      balances: [alice, bob, carol].map((player) => ({ player, balance: '5000000000' })),
      pot: '3000000000',
      roundId: '1',
      turn: { seatKey: 2, player: bob, gate1: null, gate2: null, deadline: null },
    },
    messages: [{ kind: 'timeout', hash: 'h1', roundId: '1', player: alice, sentAt, endsRound: true }],
  });

/**
 * Opens table A in testnet mode with a console message of 5 wallets and a state message with Alice,
 * Bob and Carol seated, the turn of Alice and max seats 3.
 */
export const seatThree = async (page: Page, backend?: FakeBackend): Promise<{ readonly backend: FakeBackend; readonly three: Three }> => {
  const fake =
    backend ??
    (await installFakeBackend(page, {
      console: (addresses) => [consoleMessage({ tables: [TABLE_A], wallets: addresses.map((address) => ({ address, seqno: 0, ton: '10000000000', dgs: '0' })) })],
      tables: { [TABLE_A]: { states: [stateMessage()] } },
    }));
  await openTestnetConsole(page);
  await page.evaluate((address) => {
    window.location.hash = `#/table/${address}`;
  }, TABLE_A);
  await expect(playerRow(page, 'Alice')).toBeVisible();
  const [alice = '', bob = '', carol = ''] = fake.addresses();
  const three = { alice, bob, carol };
  fake.sendState(TABLE_A, threeSeatedState(three));
  await expect(page.getByTestId('seated-row-Carol')).toBeVisible();

  return { backend: fake, three };
};
