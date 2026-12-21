---
title: TestGameTable Contract
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/contracts/table]]"
  - "[[docs/specs/gameplay/cards]]"
  - "[[docs/specs/testing]]"
  - "[[docs/specs/demo]]"
---

# TestGameTable Contract

## Requirements

### Purpose
This spec sets the test build TestGameTable. TestGameTable adds the message `SetNextCards`, which sets a queue of next cards, on top of the code that it shares with GameTable.

### Intent
1. TestGameTable must differ from GameTable only by the message `SetNextCards` and the next-card queue.
2. While the next-card queue holds a card, each draw of TestGameTable must take the first card of the queue. TestGameTable must use `random()` only when the queue is empty.
3. TestGameTable must never deploy to TON testnet or mainnet. Only the contract tests and the simulated mode of the console deploy it.

## Design

### Terms

- **Next-card queue:** an ordered list of card values in the storage of TestGameTable. Each draw takes the first card of the list.
- **Pick function:** the function that picks the card value of a draw. GameTable uses `randomPick`, which uses `random()`. TestGameTable uses `queuePick`, which uses the next-card queue first.
- **Source state:** the value that a pick function reads and returns changed. For GameTable it is null. For TestGameTable it is the `nextCards` reference.

### Shared code

Serves intent 1 and principle 3.

`TestGameTable.tolk` imports the same shared modules as `GameTable.tolk` (see `contracts/table.md`, *Files*). It differs only in these parts:

| Part | GameTable | TestGameTable |
|---|---|---|
| Storage root | `TableStorage`: the origin and up to 3 references | `TestTableStorage`: the same fields and one more reference `nextCards` |
| Message union | `TableMessage` | `TableMessage | SetNextCards` |
| Pick function | `randomPick` | `queuePick` |
| Source state | null | the `nextCards` reference |
| Error codes | `TableError` | `TableError` and the group 1700 |

The getters, the events, the other messages, the checks and the fees are the same. TestGameTable has no getter that GameTable does not have.

The shared modules take a pick function and a source state as parameters. They do not name the queue.

```tolk
type DrawPick = (Shoe, cell?) -> (int, cell?)   // (shoe, source state) -> (card value, new source state)

fun Shoe.draw(mutate self, mutate sourceState: cell?, pick: DrawPick): int
```

- `shoe.tolk` holds `DrawPick`, `Shoe.draw` and `randomPick`.
- `Shoe.draw` calls the pick function, sets `sourceState` to the new source state, and removes the card from the shoe.
- Each shared function that can draw a card passes the pick function and the source state to the next call, down to `Shoe.draw`.
- The contract file passes them in. `GameTable.tolk` passes `randomPick` and null. `TestGameTable.tolk` passes `queuePick` and its `nextCards` reference, and saves the new source state as `nextCards`.
- A pick function returns the new source state, because a Tolk 1.5 function type has no `mutate` parameter.
- `queuePick` and `SetNextCards` are only in `test-cards.tolk`, which only `TestGameTable.tolk` imports. So no file that GameTable compiles refers to the queue (principle 3).

The shared modules use no generic type parameter for the pick. Tolk 1.5 resolves a method on a generic type only through the imports of the file of the generic function. So `shoe.tolk` would have to import the queue file, and that breaks principle 3. A probe with Tolk 1.5 showed this.

### SetNextCards

Serves intents 1 and 2, `gameplay/cards.md` intent 2 and `demo.md` intent 4.

```tolk
struct (0x…) SetNextCards {   // opcode: the CRC-32 of the text SetNextCards (contracts/table.md, Messages)
    cards: Cell<NextCards>
}

struct NextCards {
    count: uint8
    values: bits192        // up to 32 card values of 6 bits, first card first
}
```

- Each sender can send `SetNextCards`. The table is a test build, so it needs no sender check.
- `SetNextCards` replaces the whole queue. An empty list clears the queue.
- TestGameTable rejects the message when one of these is true:
  1. The list holds more than 32 cards (`1700 QueueTooLong`).
  2. A card value is more than 51 (`1701 CardValue`).
  3. The list holds a card value more times than the shoe holds it (`1702 NotInShoe`).
- `SetNextCards` follows the fee rules of `contracts/table.md`.

### Draw from the queue

Serves intent 2 and `gameplay/cards.md` intent 1.

1. When the queue holds a card, `queuePick` returns the first card value, and a new source state with that card removed from the queue.
2. `Shoe.draw` removes that card from the shoe: it subtracts 1 from the count of that value and from `cardsLeft`.
3. When the queue is empty, `queuePick` returns the result of `randomPick`, so the draw uses `random()`.

The reshuffle rule stays the same. A reshuffle only fills the shoe, so a queued card is always in the shoe when the table draws it. The check of `NotInShoe` makes this true at the time of `SetNextCards`.

A rule test sends `SetNextCards` with the two gate cards and the hit card, in the order of the draws (`testing.md`).

### Deploys

Serves intent 3 and principle 3.

- The deploy scripts in `contracts/scripts/` deploy GameLobby, which deploys only GameTable.
- The contract tests deploy TestGameTable directly, with the deploy data of a table. The deploy data holds the initial state of `contracts/table.md` and an empty next-card queue, so the start check passes. The origin of the deploy data names a test address as its lobby. That address sends the `InitTable` with the config of the test (`contracts/table.md`, *Init*), and it gets the `TableReady` of the table.
- The console in simulated mode deploys TestGameTable on the `@ton/sandbox` chain (`demo.md`). The console in testnet mode uses only GameTable.
- The table checks that its address equals the hash of its own code and deploy data on each message (`table.md`, *Start check*). So TestGameTable cannot run at the GameTable address. The two builds run at different addresses, and `random()` mixes the account address into its seed. So the two builds never draw the same random cards. A test that compares them sets the cards of TestGameTable through `SetNextCards`.
- TestGameTable is not a production contract. CI computes no version hash for it (`versioning.md`).

### Proof that GameTable has no test code

Serves intent 1 and principle 3.

These automated checks run in CI:

1. A test sends a `SetNextCards` message to GameTable. The message fails with `0xFFFF` and changes nothing.
2. A CI test reads the ABI of GameTable and of TestGameTable from the Acton build. The message set of TestGameTable less the message set of GameTable is exactly `SetNextCards`. The two getter sets are equal.
3. A CI test searches `GameTable.tolk` and each file that it imports. No file holds the text `SetNextCards`, `NextCards` or `queuePick`.

## Acceptance criteria

- [ ] The ABI check of *Proof that GameTable has no test code*, step 2, passes. A fixture ABI of GameTable with one extra getter fails it. (intent 1)
- [ ] The search check of step 3 passes. A fixture file that imports `test-cards.tolk` into GameTable fails it. (intent 1)
- [ ] A `SetNextCards` message to GameTable fails with `0xFFFF`. Each getter returns the same values before and after it. (intent 1)
- [ ] A test plays the same game on GameTable and on TestGameTable, each at its own address. The test sends `SetNextCards` to TestGameTable with the cards that GameTable drew. Each getter gives the same values after each step, except `get_table_wallet`, which depends on the table address. (intent 1)
- [ ] After `SetNextCards` with the cards 4, 9 and 6, the next round draws 4 and 9 as the gate cards and 6 as the hit card. (intent 2)
- [ ] After the queue is empty, the next draw of TestGameTable calls `randomPick`, the same random draw function that GameTable uses. (intent 2)
- [ ] A draw from the queue lowers `cardsLeft` by 1. (intent 2)
- [ ] `SetNextCards` with 33 cards, with a card value of 52, or with a card that the shoe does not hold fails and changes nothing. (intent 2)
- [ ] A search of `contracts/scripts/` and of the testnet mode code of the console finds no deploy of TestGameTable. (intent 3)

## Open questions

- Must the console in simulated mode read the queue? This spec gives TestGameTable no queue getter.
