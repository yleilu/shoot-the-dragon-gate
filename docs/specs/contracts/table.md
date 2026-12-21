---
title: GameTable Contract
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/cards]]"
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/gameplay/table-flow]]"
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/contracts/test-table]]"
  - "[[docs/specs/contracts/jetton]]"
  - "[[docs/specs/contracts/lobby]]"
  - "[[docs/specs/architecture]]"
  - "[[docs/specs/versioning]]"
---

# GameTable Contract

## Requirements

### Purpose
This spec sets the code-level design of the GameTable contract in Tolk 1.5 with Acton 1.2.1. The gameplay specs set the rules that GameTable enforces. This spec sets the storage, the messages, the getters, the events, the error codes, the fees and the files that enforce them.

### Intent
1. GameTable must enforce each intent of `gameplay/cards.md`, `gameplay/round.md`, `gameplay/table-flow.md` and `gameplay/money.md`.
2. GameTable must report each change of a seat, a player balance, the pot, the round and the upkeep state in an event.
3. Each message must carry the TON for its own gas. GameTable must never pay that gas from its own TON balance, and must return the excess TON to the payer of the message, unless the design sends it on with a message that the same action needs.

## Design

### Terms

- **Contract file:** `GameTable.tolk` or `TestGameTable.tolk`. It holds the contract declaration, the entry points and the getters.
- **Shared module:** a Tolk file in `contracts/contracts/` that both contract files import. It holds no entry point and no getter.
- **Seat key:** a number that GameTable gives to each seat at the Join. A later Join gets a larger seat key. So the order of the seat keys is the seat order.
- **Cursor:** the seat key of the last player whose turn started. The next turn starts at the first seat key after the cursor.
- **Turn:** the state of a round that waits for a Shoot, a Pass, a Timeout or a Leave of the player on turn.
- **Payer:** the address that pays the TON of a message. For a transfer notification, the payer is the transfer initiator (see `contracts/jetton.md`). For an `InitTable` and a `ResponseWalletAddress`, the payer is the lobby of the origin (see *Gas and fees*). For each other message, the payer is the sender.
- **Upkeep interface:** see `versioning.md`. This spec sets its names and its fields in *Upkeep interface*.
- **Event:** an external out message that GameTable sends with `createExternalLogMessage`.
- **Origin:** the lobby address and the table index of a table (`TableOrigin`). The deploy data holds it, and it never changes.
- **Lobby of the origin:** the address in the field `lobby` of the origin. It is the only sender of an accepted `InitTable` (see *Init*).

### Files

Serves intent 1 and principle 3.

Tolk requires the entry points and the getters in the contract file, and Tolk has no traits. So the shared modules hold all the rules, and each contract file stays thin.

| File | Holds |
|---|---|
| `GameTable.tolk` | The contract declaration, `onInternalMessage`, `onBouncedMessage` and the getters. Each entry point and each getter only calls a function of a shared module. |
| `table-messages.tolk` | The message structs, the event structs and the union type of the accepted messages. |
| `table-storage.tolk` | The storage structs, and the load and save functions. |
| `table-errors.tolk` | The enum `TableError`. |
| `table-config.tolk` | The start check (see *Start check*). |
| `rules.tolk` | Pure functions: the rank of a card, adjacent gates, the result of a Shoot. They read no storage. |
| `shoe.tolk` | The shoe, the reshuffle, the draw, the type `DrawPick` and the pick function `randomPick` (see *Shoe*). The draw takes a pick function and a source state as parameters (see `contracts/test-table.md`, *Shared code*). |
| `ledger.tolk` | The balances, the pot, the totals and the withdraws in flight (see *Ledger*). |
| `seats.tolk` | Join, Leave, the turn advance and the pot check (see *Turn advance*). |
| `handlers.tolk` | One function for each message. Each function runs the checks in the order of *Message checks*, then calls `seats.tolk`, `ledger.tolk`, `shoe.tolk` and `rules.tolk`. |
| `getters.tolk` | One function for each getter. |
| `fees.tolk` | The minimum TON of each message and the excess return (see *Gas and fees*). |
| `events.tolk` | One function for each event. |

`TestGameTable.tolk` imports the same shared modules. `contracts/test-table.md` sets the only differences. GameTable contains no test-only message, getter or state (principle 3). No shared module refers to `SetNextCards` or to the next-card queue.

The jetton message structs come from `contracts/jetton/` through the import mapping (see `contracts/jetton.md`).

### Storage layout

Serves intent 1 and principle 2.

The root cell holds the origin and up to three references. So a handler loads only the cells that it needs, with `lazy`.

```tolk
struct TableStorage {
    origin: TableOrigin          // set at the deploy. It never changes.
    config: Cell<TableConfig>?   // null until the table accepts InitTable
    ledger: Cell<Ledger>
    game: Cell<GameState>
}

struct Version {
    major: uint16
    minor: uint16
    patch: uint16
}

struct TableOrigin {
    lobby: address         // the lobby that opened the table
    tableIndex: uint64     // the table index that the lobby gave to the table
}

struct TableConfig {
    version: Version
    jettonMaster: address
    maintainer: address
    blind: coins
    turnTime: uint32       // seconds
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

struct InFlightWithdraw {
    player: address
    amount: coins
    sentAt: uint32
}

struct Ledger {
    tableWallet: address?                          // null until the jetton master replies
    balances: map<address, coins>                  // holds only balances above 0
    pot: coins
    acceptedTotal: coins                           // sum of all accepted deposits
    withdrawnTotal: coins                          // sum of all withdraws, in flight included
    nextQueryId: uint64
    withdrawsInFlight: map<uint64, InFlightWithdraw>
}

struct Seat {
    player: address
    paid: bool            // paid the pot blind of the current pot
    pendingSkip: bool
    timeoutCount: uint2   // 0 or 1. At 2, the seat is removed.
}

struct Turn {
    seatKey: uint32
    gate1: uint8          // card value 0 to 51
    gate2: uint8
    deadline: uint32      // block time
}

struct Shoe {
    cardsLeft: uint16
    counts: uint208       // 52 counts of 4 bits. Count i is the number of cards of value i in the shoe.
}

struct GameState {
    seats: map<uint32, Seat>   // key: seat key
    nextSeatKey: uint32        // starts at 1
    cursor: uint32             // starts at 0
    roundId: uint64            // starts at 0
    turn: Turn?                // null when no turn waits
    shoe: Shoe
}
```

- The lobby writes the origin and the initial state in the deploy data (see `contracts/lobby.md`, *Table address*). The lobby sends the config in `InitTable` (see *Init*). So the table gets the maintainer address, the jetton master, the version and the parameters from `InitTable`, not from the deploy data.
- The deploy data holds the origin and no config. The lobby gives each table a different table index. So two tables have different deploy data and different addresses, also with the same parameters. The address of a table depends only on the lobby address and the table index.
- The root cell holds the origin (267 + 64 bits), one bit for the null config and up to three references. The config cell holds two addresses of 267 bits, the version, the blind of at most 124 bits and 56 bits of other fields. That is less than 1023 bits, so the config fits in one cell.
- The **initial state** is the storage of a table at its deploy: the origin, no config, an empty ledger and the deploy game state. The empty ledger has no table wallet, no balance, a pot of 0, both totals at 0, `nextQueryId` 0 and no withdraw in flight. The deploy game state has no seat, `nextSeatKey` 1, cursor 0, round id 0, no turn and an empty shoe: `cardsLeft` 0 and each count 0. The initial state does not depend on the config.
- An accepted `InitTable` stores the config and fills the shoe for the deck count of the config, as a reshuffle does (see *Shoe*). After that, the game state is the **new game state**: the deploy game state with a full shoe.
- The ledger cell holds one address of 267 bits, three coins fields of at most 124 bits, `nextQueryId` and two map bits. That is less than 1000 bits, so the ledger fits in one cell.
- The balance of a player with no entry in `balances` is 0. A handler removes an entry when the balance becomes 0.
- The seat order is the order of the keys of `seats`. A Join adds the key `nextSeatKey`, so the new seat is at the end of the seat order.
- A handler finds the seat of an address with a scan of `seats`. The maximum seats are 10 or fewer, so the scan has a fixed limit.
- `deckCount`, `minPlayers` and `maxSeats` use 8 bits. So a deploy can hold a value outside the allowed range, and the start check can reject it.

### Start check

Serves intent 1, `gameplay/cards.md` intent 1, `gameplay/round.md` intent 4, `gameplay/table-flow.md` intent 7 and principle 2.

The start check rejects a message when one of these is true:

1. The deck count is outside 1 to 15.
2. The minimum players value is less than 2.
3. The maximum seats value is more than 10.
4. The minimum players value is more than the maximum seats.
5. The blind is 0. The blind must be greater than 0, so that a bet of 0 is never legal.
6. The turn time is more than 3600 seconds. A turn time near the `uint32` limit overflows the turn deadline (the block time plus the turn time), so each message that starts a turn fails and the table stays stuck.
7. The address of the table is not the address of a deploy with the same origin and the initial state.

Items 1 to 6 are the **config check**. They check the config of an `InitTable` before the table stores it (see *Init*). The config never changes after the table stores it. So a later message does not run items 1 to 6 again.

Item 7 is the **address check**. Each handler runs it first, before each other check, on each message. This includes `InitTable` and the first message of a deploy. So a deploy with a bad value fails and changes nothing, also a direct deploy with no lobby. Item 7 builds and hashes a few cells on each message. The minimum TON of each message covers that gas (see *Gas and fees*).

The deploy data of a direct deploy can hold any value. So no flag in the storage can mark the storage as checked, and no flag can mark the ledger as empty at the deploy.

Check 7 rejects a direct deploy whose storage is not the initial state. So money enters a table only through an accepted deposit (principle 2), and a config enters a table only through an accepted `InitTable`. The check works as follows:

- The address of a contract is the hash of its code and its deploy data. The origin and the code never change after the deploy.
- The table builds the deploy data from its origin and the initial state. It computes the address from that deploy data and its own code. It compares that address with its own address.
- A table that the lobby deployed has the initial state in its deploy data. So the two addresses are equal for each later message, also after `InitTable`, deposits and rounds.
- A deploy with a config, with a ledger that is not empty or with a game state that is not the deploy game state has different deploy data, so it has a different address. Its first message fails, and the deploy changes nothing.

For TestGameTable, check 7 builds the deploy data with an empty next-card queue (see `contracts/test-table.md`, *Deploys*).

### Init

Serves intent 1, `gameplay/cards.md` intent 1, `gameplay/round.md` intent 4, `gameplay/table-flow.md` intent 7 and principle 2.

A table gets its config from one message: `InitTable { config: Cell<TableConfig> }`. The lobby sends it as the body of the deploy message (`contracts/lobby.md`, *Open a table*, step 5). The table accepts `InitTable` only when each of these is true:

1. The sender is the lobby of the origin (`NotLobby`).
2. The table holds no config yet (`AlreadyInitialized`).
3. The config of the message passes the config check (items 1 to 6 of *Start check*).
4. The TON covers the minimum TON of an `InitTable` (`NotEnoughTon`).

Before the table stores a config, it accepts only two messages: an `InitTable` from the lobby of the origin, and a message with an empty body. An `InitTable` from a different sender fails with `NotLobby`. Each other message with a body fails with `NotInitialized` and changes nothing. This includes a message with an unknown opcode. `onBouncedMessage` ignores each bounce, because the table wallet is not known yet (`contracts/jetton.md`, *Failed withdraw*, step 1).

**Why the sender check protects the parameters.** The address of a table depends only on its code and its origin (`contracts/lobby.md`, *Table address*). The config is not in the address, so the address does not protect the config. The sender check of item 1 protects it:

- The origin is in the deploy data, and check 7 ties the deploy data to the address. A deploy with a different lobby in its origin has a different address. That address is not a table address of the lobby, so the table list of the lobby never names it (`contracts/lobby.md`, *Table list*).
- So at the table address of index i of a lobby L, only L can send an accepted `InitTable`. L sends `InitTable` only in the deploy message of an open, with the parameters of that open. L gives each index to one open only.
- Item 2 rejects a second `InitTable`, also from L. So the config never changes after the first accepted `InitTable`.

**Why a front-run deploy cannot take a table.** Each sender can compute the state init of the next table index and deploy it before the lobby does. The state init of that address is fixed: a different state init gives a different address. So a front-run deploy has two possible results:

- The deploy carries `InitTable` or a different message. The message fails with `NotLobby` or `NotInitialized` and changes nothing. The account stays without code.
- The deploy carries an empty body. The account gets the code and the initial state, the same storage that the deploy of the lobby gives.

Then the deploy message of the lobby arrives. When the account already has the code, the chain ignores the state init of the message, and the table accepts the `InitTable` of the lobby. So the open gets the parameters of its opener in each case. A front-run also cannot use up the index. The lobby gives the index at the open, and no message to the table changes `nextTableIndex`. A front-run deploy pays its own TON. TON that it leaves in the table stays there and pays the storage fee (see *Storage fee*). A front-runner cannot send `TableReady` for the table either: only the table code sends it, after an accepted `InitTable` and an accepted wallet reply (`contracts/lobby.md`, *Table ready*).

### Messages

Serves intent 1.

Each message is a Tolk struct with a 32-bit opcode, `struct (0x…) Name { … }`. The opcode of a message of this spec is the CRC-32 of its struct name. For example, the opcode of `Join` is the CRC-32 of the text `Join`. The jetton messages keep the opcodes of the jetton (see `contracts/jetton.md`).

| Message | Sender | Fields | Gameplay source |
|---|---|---|---|
| `InitTable` | The lobby of the origin | `config: Cell<TableConfig>` | *Init* and `contracts/jetton.md`, *Wallet discovery* |
| `Join` | A player | none | `gameplay/table-flow.md` intent 1 |
| `Leave` | A seated player | none | `gameplay/table-flow.md` intents 1, 4 and 5 |
| `Shoot` | The player on turn | `bet: coins`, `choice: Choice?` | `gameplay/round.md` intents 2, 3, 4 and 7 |
| `Pass` | The player on turn | none | `gameplay/round.md` intent 5 |
| `Timeout` | The maintainer | `roundId: uint64` | `gameplay/round.md` intent 6 |
| `Withdraw` | A player with no seat | `amount: coins` | `gameplay/money.md` intent 2 |
| `TransferNotificationForRecipient` | The table wallet | jetton v2.1 layout | `gameplay/money.md` intent 1 |
| `ResponseWalletAddress` | The jetton master | jetton v2.1 layout | `contracts/jetton.md` |

`enum Choice { Low = 0, High = 1 }`.

No message holds a seat list, a balance, a result or the address of a different player. The table identifies a player only by the sender address (`gameplay/table-flow.md`).

The dispatch in `onInternalMessage`:

```tolk
type TableMessage = InitTable | Join | Leave | Shoot | Pass | Timeout | Withdraw
                  | TransferNotificationForRecipient | ResponseWalletAddress

fun onInternalMessage(in: InMessage) {
    if (in.body.isEmpty()) {
        return;   // a TON top-up for the storage fee
    }
    val msg = lazy TableMessage.fromSlice(in.body);
    match (msg) {
        InitTable => handleInitTable(in),
        Join => handleJoin(in),
        // one line for each other message
        else => throw 0xFFFF,
    }
}
```

`onBouncedMessage` handles only a bounced `AskToTransfer` of a Withdraw (see `contracts/jetton.md`, *Failed withdraw*).

The table sends one message of its own to the lobby: `TableReady { tableIndex: uint64 }` (`contracts/lobby.md`, *Table ready*). Its opcode is the CRC-32 of its struct name.

After the table stores a config, a message with an unknown opcode fails with code `0xFFFF` and changes nothing (principle 6). Before that, it fails with `NotInitialized` (see *Init*).

### Message checks

Serves intent 1 and principle 6.

Each handler runs the address check (item 7 of *Start check*) first. Each handler other than `InitTable` then checks that the table holds a config (`NotInitialized`). Then each handler runs its own checks in this order. A failed check throws the error code of *Error codes*. A thrown error changes nothing, and the bounce returns the TON of a bounceable message to the sender (principle 6).

| Message | Checks, in order |
|---|---|
| `Join` | The sender has no seat (`AlreadySeated`). The number of seats is less than the maximum seats (`TableFull`). The player balance of the sender is at least one blind (`JoinBelowBlind`). The TON covers the minimum (`NotEnoughTon`). |
| `Leave` | The sender has a seat (`NotSeated`). The TON covers the minimum. |
| `Shoot` | A turn waits (`NoTurn`). The sender is the player on turn (`NotOnTurn`). The block time is before the turn deadline (`TurnExpired`). The bet is at least one blind (`BetBelowBlind`). The bet is at most the pot (`BetAbovePot`). The balance covers the worst loss (`BalanceTooLow`). Equal gate ranks need a choice (`ChoiceMissing`). The TON covers the minimum. |
| `Pass` | A turn waits. The sender is the player on turn. The block time is before the turn deadline. The TON covers the minimum. |
| `Timeout` | The sender is the maintainer (`NotMaintainer`). A turn waits and its round id is the current round id (`WrongRoundId`). The block time is at or after the turn deadline (`TurnNotExpired`). The TON covers the minimum. |
| `Withdraw` | The sender has no seat (`SeatedWithdraw`). The amount is at most the balance (`AboveBalance`). The table wallet is known (`WalletUnknown`). The sender is in the basechain (`WrongWorkchain`). The TON covers the minimum (`NotEnoughTon`). |
| `InitTable` | The sender is the lobby of the origin (`NotLobby`). The table holds no config yet (`AlreadyInitialized`). The config of the message passes the config check (codes 1000 to 1003, 1005 and 1006). The TON covers the minimum (`NotEnoughTon`). |
| `TransferNotificationForRecipient` | The sender is the table wallet (`NotTableWallet`). After this check, the handler never throws (see `contracts/jetton.md`, *Deposit*). |
| `ResponseWalletAddress` | The sender is the jetton master (`NotJettonMaster`). The table wallet is not known yet (`WalletKnown`). |

The TON check of the table covers `Join`, `Leave`, `Shoot`, `Pass`, `Timeout`, `Withdraw` and `InitTable`. `TransferNotificationForRecipient` and `ResponseWalletAddress` have no TON check. The jetton contracts send these two messages, not a player, so the table cannot set how much TON they carry. A TON check on a transfer notification could also reject a real deposit (see `contracts/jetton.md`, *Deposit*).

When the gate ranks differ, the `choice` field of a Shoot has no effect.

After all checks pass, the handlers do these effects. `gameplay/round.md`, `gameplay/table-flow.md` and `gameplay/money.md` set each effect. This spec sets only the code path.

- **Join:** add a seat at `nextSeatKey`, with `paid` false. When no turn waits and the number of seats now equals the minimum players, run the turn advance.
- **Leave from a player who is not on turn:** remove the seat. Run nothing else.
- **Leave from the player on turn:** end the turn with no money move, remove the seat, run the pot check, then run the turn advance.
- **Shoot:** draw the hit card, apply the result of `rules.tolk` to the balance and the pot, set the timeout count to 0, end the turn, run the pot check, then run the turn advance.
- **Pass:** set the timeout count to 0, end the turn, run the pot check, then run the turn advance.
- **Timeout:** add 1 to the timeout count. At 2, remove the seat. End the turn, run the pot check, then run the turn advance.
- **InitTable:** store the config, fill the shoe for the deck count of the config, then send `RequestWalletAddress` (see *Init* and `contracts/jetton.md`, *Wallet discovery*).
- **Withdraw, transfer notification, wallet reply:** see `contracts/jetton.md`. The wallet reply sends `TableReady` to the lobby of the origin, with its excess (see *Gas and fees*).

### Turn advance

Serves intent 1, `gameplay/table-flow.md` intents 2, 3 and 6, and `gameplay/round.md` intent 1.

`seats.tolk` holds one function for the turn advance. Each handler that ends a turn or starts the first turn calls it. The function runs this loop:

1. When the number of seats is less than the minimum players, set `turn` to null and stop.
2. Find the next seat: the first seat key after the cursor, or else the first seat key. Set the cursor to that seat key.
3. When the balance is less than one blind and the seat has a pending skip, remove the seat. Go to step 1.
4. When the balance is less than one blind and the seat has no pending skip, set the pending skip. Go to step 1.
5. Remove the pending skip. When `paid` is false, move one blind from the balance to the pot and set `paid` to true.
6. Reshuffle when the shoe holds fewer than half of the cards of a full shoe. Draw the two gate cards. Add 1 to the round id.
7. When the gate ranks are adjacent, the round ends with no move. Run the pot check. Go to step 1.
8. Else set `turn` with the gate cards and the deadline: the block time plus the turn time. Stop.

The pot check runs after each round: after step 7 and after each handler that ends a turn. It never runs after a skip or a seat removal at a turn start. When the pot plus the blinds still due is less than the number of seats × blind, the pot ends. The table sets `paid` to false for each seat. The pot amount stays.

Each player gets at most one skip and one removal in one loop. No game rule limits a chain of rounds with adjacent gates (see *Gas and fees*).

### Shoe

Serves intent 1 and `gameplay/cards.md` intents 1 and 2.

- `Shoe.counts` holds 52 counts of 4 bits, one for each card value. A full shoe has the deck count in each count, and `cardsLeft` is the deck count × 52. A deck count of 15 or less fits in 4 bits.
- A reshuffle sets each count to the deck count, and `cardsLeft` to the full value.
- A draw calls a pick function, which returns a card value. The draw subtracts 1 from the count of that value and from `cardsLeft`.
- The pick function `randomPick` takes `r = random.range(cardsLeft)`. It walks the 52 counts and returns the card value at position `r`. The walk has 52 steps, so its gas has a fixed limit.
- GameTable draws only with `randomPick`, so only with `random()`. The deploy data and the messages hold no seed.

`contracts/test-table.md` sets the pick function type and how the draw of TestGameTable takes a card from the next-card queue first.

### Ledger

Serves intent 1 and principle 2.

After each message, this equation holds:

`sum(balances) + pot = acceptedTotal − withdrawnTotal`

- A deposit adds the amount to a balance and to `acceptedTotal`.
- A blind and a result move an amount between a balance and the pot. The totals stay.
- A Withdraw removes the amount from the balance and adds it to `withdrawnTotal`. The amount is in flight until the jetton transfer ends.
- A bounced Withdraw adds the amount back to the balance and removes it from `withdrawnTotal` (see `contracts/jetton.md`).
- Stray jettons change no field of the ledger (principle 2).

### Round id

Serves `gameplay/round.md` intent 6 and `architecture.md` intent 1.

- GameTable stores a round id. It is 0 after the deploy.
- GameTable adds 1 to the round id each time a round starts, when it draws the gate cards (see `gameplay/round.md`).
- The Timeout message holds a round id.
- GameTable rejects a Timeout whose round id is not the current round id. The rejected Timeout changes nothing (principle 6).
- A client reads the round id from the upkeep getter and from the upkeep event (see *Upkeep interface*).

So a late Timeout or a second copy of a Timeout fails and changes nothing. It costs the maintainer only a fee.

### Upkeep interface

Serves intent 2, `architecture.md` intent 4 and `versioning.md` intent 3.

These four parts form the upkeep interface: the Timeout message, the upkeep event, the upkeep getter and the version getter. Their names, opcodes, fields, return types and field order never change across versions (`versioning.md`, *Timeout across versions*).

```tolk
struct (0x…) Timeout {
    roundId: uint64
}

struct (0x…) UpkeepState {      // the event body, and the return type of the getter
    roundId: uint64
    playerOnTurn: address?     // null when no turn waits
    turnDeadline: uint32       // 0 when no turn waits
}

get fun get_upkeep_state(): UpkeepState

get fun get_version(): (int, int, int)   // MAJOR, MINOR, PATCH
```

The backend reads `get_version()` to find an out-of-date table (`versioning.md`, *Checks of the backend*). So the version getter is frozen too.

GameTable sends the `UpkeepState` event each time one of its three values changes. So the backend can follow the turn deadline from the events alone.

### Getters

Serves intent 2 and `architecture.md` intent 4.

| Getter | Returns |
|---|---|
| `get_upkeep_state()` | `UpkeepState` (frozen, see *Upkeep interface*). |
| `get_version()` | MAJOR, MINOR and PATCH as three integers (frozen, see *Upkeep interface* and `versioning.md`). |
| `get_origin()` | `TableOrigin`: the lobby address and the table index. |
| `get_config()` | `TableConfig`, or null before the table accepts `InitTable`. |
| `get_table_wallet()` | The table wallet address, or null. |
| `get_ledger()` | The pot, `acceptedTotal` and `withdrawnTotal`. |
| `get_balances()` | The map of all player balances. |
| `get_balance(player: address)` | The balance of one player. 0 when the map has no entry. |
| `get_seats()` | The seats in the seat order, each with its seat key and its `Seat` fields. |
| `get_round()` | The round id, the turn (seat key, player, gate cards, deadline) or null, and the cursor. |
| `get_shoe()` | `cardsLeft` and the full shoe size. |
| `get_withdraws_in_flight()` | The map of the withdraws in flight. |

Before the table accepts `InitTable`, each getter returns the values of the initial state. `get_config()` returns null, `get_version()` returns 0, 0 and 0, and `get_shoe()` returns a full shoe size of 0. A client reads the version 0.0.0 as a table that is not ready (`versioning.md`, *Terms*).

The invariant fuzz tests read `get_balances()` and `get_ledger()` after each step (`testing.md`).

### Events

Serves intent 2.

Each event body is a struct with a 32-bit event id. The event id is the CRC-32 of the struct name, the same as an opcode (see *Messages*).

| Event | Fields | Sent when |
|---|---|---|
| `UpkeepState` | see *Upkeep interface* | The round id, the player on turn or the turn deadline changes. |
| `SeatAdded` | `player`, `seatKey` | A Join succeeds. |
| `SeatRemoved` | `player`, `reason`: Leave, ShortTurn or Timeout | A seat is removed. |
| `TurnSkipped` | `player` | A turn start skips a player. |
| `RoundStarted` | `roundId`, `player`, `gate1`, `gate2` | The table draws the gate cards. |
| `RoundEnded` | `roundId`, `player`, `outcome`, `hitCard?`, `choice?`, `bet`, `amount` | A round ends. `outcome` is Adjacent, Win, Lose, Post, SameRank, Pass, Timeout or Leave. |
| `BalanceChanged` | `player`, `balance`, `reason`: Deposit, Blind, Result, Withdraw or WithdrawReturned | A player balance changes. |
| `PotChanged` | `pot` | The pot changes. |
| `PotEnded` | `pot` | The pot check ends the pot. |
| `DepositAccepted` | `player`, `amount` | The table credits a deposit. |
| `StrayJettons` | `amount` | A notification from the table wallet has no transfer initiator. |
| `WithdrawSent` | `player`, `amount`, `queryId` | A Withdraw sends its jetton transfer. |
| `WithdrawReturned` | `player`, `amount`, `queryId` | A bounced Withdraw returns to the balance. |
| `TableWalletSet` | `wallet` | The table stores its table wallet. |

A client folds these events in `lt` order (`architecture.md`, *Table object*). After each fold, its copy equals the values of the getters.

### Error codes

Serves intent 1.

`table-errors.tolk` holds one integer enum. Each check throws with `assert (…) throw TableError.<Name>`.

| Group | Code | Name |
|---|---|---|
| Start | 1000 | `DeckCount` |
| Start | 1001 | `MinPlayers` |
| Start | 1002 | `MaxSeats` |
| Start | 1003 | `MinAboveMax` |
| Start | 1004 | `NotInitialState` |
| Start | 1005 | `BlindZero` |
| Start | 1006 | `TurnTimeTooLong` |
| Init | 1007 | `NotInitialized` |
| Init | 1008 | `NotLobby` |
| Init | 1009 | `AlreadyInitialized` |
| Fees | 1100 | `NotEnoughTon` |
| Seats | 1200 | `AlreadySeated` |
| Seats | 1201 | `NotSeated` |
| Seats | 1202 | `TableFull` |
| Seats | 1203 | `JoinBelowBlind` |
| Turn | 1300 | `NoTurn` |
| Turn | 1301 | `NotOnTurn` |
| Turn | 1302 | `TurnExpired` |
| Turn | 1303 | `TurnNotExpired` |
| Turn | 1304 | `WrongRoundId` |
| Turn | 1305 | `NotMaintainer` |
| Bet | 1400 | `BetBelowBlind` |
| Bet | 1401 | `BetAbovePot` |
| Bet | 1402 | `BalanceTooLow` |
| Bet | 1403 | `ChoiceMissing` |
| Money | 1500 | `SeatedWithdraw` |
| Money | 1501 | `AboveBalance` |
| Money | 1502 | `WalletUnknown` |
| Money | 1503 | `WrongWorkchain` |
| Jetton | 1600 | `NotTableWallet` |
| Jetton | 1601 | `NotJettonMaster` |
| Jetton | 1602 | `WalletKnown` |
| Lobby | 1800 | `OpenTonTooLow` |
| Lobby | 1801 | `NotLobbyTable` |

The codes start at 1000, so they never collide with a TVM exit code or a code of the jetton. An unknown opcode throws `0xFFFF` after the table stores a config, and `NotInitialized` before that (see *Init*). `contracts/test-table.md` adds the group 1700. The group 1800 belongs to GameLobby, not to GameTable. `TableError` holds no code of this group. The lobby sends code 1800 in its `TableOpenRefused` message (`contracts/lobby.md`, *Open a table*). Code 1801 is the exit code of a `TableReady` that the lobby rejects (`contracts/lobby.md`, *Table ready*).

### Gas and fees

Serves intent 3, `architecture.md` intent 2 and principle 6.

- Each message has a minimum TON. GameTable computes it at run time from the fee config of the chain, so the minimum follows a change of the fee prices:
  1. `fees.tolk` holds one gas constant for each message: the gas units of the worst path of that message, also a turn advance with skips, removals and 5 rounds with adjacent gates. A gas test measures each worst path.
  2. The fee of the message is the gas fee of these gas units at the current gas prices of the basechain (config parameter 21, `calculateGasFee` of Tolk).
  3. When the minimum also covers later steps, the fee also includes the forward fee of each message of those steps (config parameter 25, `calculateForwardFee` of Tolk) and the gas fee of each later step. `fees.tolk` holds the bits and the cells of each such message, and the gas units of each later step, as constants. This applies to InitTable (*InitTable TON*) and Withdraw (*Withdraw TON*) in `contracts/jetton.md`. It also applies to the open minimum of the lobby (`contracts/lobby.md`, *Terms*). For it, the lobby holds these constants: `GAS_OPEN_TABLE`, the gas units of the lobby step, and `DEPLOY_MESSAGE_BITS` and `DEPLOY_MESSAGE_CELLS`, the bits and the cells of the deploy message. The lobby computes the forward fee of the deploy message from these two values.
  4. The minimum TON is the fee times the safety factor 1.5. The factor 1.5 is a design value. It covers a path that the gas test does not measure and a change of the fee prices between the read of a client and the transaction.
- A client computes the same minimum TON with the same constants and the same fee prices before it sends a message (`demo.md`, *Chain connection*).
- A **turn message** is a message that can run the turn advance: Join, Leave, Shoot, Pass and Timeout. No game rule limits a chain of rounds with adjacent gates in one turn message. The minimum TON of a turn message covers 5 rounds with adjacent gates in a row.
- A longer chain can run out of gas. Then the transaction fails and changes nothing (principle 6). A retry of the message draws new cards.
- The gas tests measure `GAS_OPEN_TABLE` (71000) and `GAS_READY_STEP` (17000) with 256 pending opens in the lobby, and `GAS_WITHDRAW` (58000) with 256 withdraws in flight. The gas of these paths grows with the number of these entries. Above 256 entries, the safety factor 1.5 may not cover the gas.
- A message with less TON than its minimum fails with `NotEnoughTon` and changes nothing.
- After the effects, the table reserves its TON balance from before the message. It sends the rest to the payer with the body `ReturnExcessesBack` of the jetton (`0xd53276db`). It sends this message with the mode that ignores errors, so a failed excess never fails the action. Withdraw, InitTable and the wallet reply are the exceptions, see below.
- An `InitTable` sends its remaining TON with the `RequestWalletAddress` message of the wallet discovery (`contracts/jetton.md`, *Wallet discovery*, step 2), not back to the payer. The table must know its jetton wallet to check that a deposit is real. The jetton master pays the reply from this TON.
- A `ResponseWalletAddress` sends its excess with `TableReady` to the lobby of the origin, not to the jetton master (`contracts/jetton.md`, *Wallet discovery*, step 4). The jetton master refuses a `ReturnExcessesBack` message. The lobby returns the excess to the opener (`contracts/lobby.md`, *Table ready*). So the TON that is left from the open goes back to the opener.
- A Timeout returns its excess to the maintainer. A Withdraw sends its TON with the jetton transfer, and the player wallet returns the excess (see `contracts/jetton.md`).
- The minimum TON of a Withdraw also covers both steps of its jetton transfer: the table wallet step and the receiver wallet step (see `contracts/jetton.md`, *Withdraw TON*).
- A message with an empty body adds its TON to the table balance. This TON pays the storage fee of the table (see *Storage fee*).
- GameTable pays no gas of a message from its own TON balance.

### Storage fee

Serves principles 2 and 7.

A table starts with almost no TON. Each transaction of the table takes the storage fee of the table from its TON balance. When the table gets few messages for a long time, the storage fee can use all its TON, and then the chain can freeze the table. A frozen table runs no message, so no player can withdraw a balance.

The contracts accept this risk. No rule sends TON for the storage fee. Each sender can add TON with a message with an empty body (*Gas and fees*), and the TON that a bounce brings stays in the table (`contracts/jetton.md`, *Failed withdraw*).

The README has a heading `## Known risks`. The text under that heading states this risk and the fix for a production version (principle 7). The fix: a TON reserve that the opener sends with the open of the table. The table keeps it with `raw_reserve` (`reserveToncoinsOnBalance` in Tolk), so the reserve pays the storage fee.

## Acceptance criteria

- [ ] A deploy through the lobby gives a table with round id 0, a pot of 0, no seat, no turn and a full shoe. The getters return these values. (intent 1)
- [ ] A test triggers each error code of the groups of GameTable in *Error codes*, from 1000 to 1602. Each failed message changes no field of the storage, and the test reads the exit code. (intent 1)
- [ ] A Join from a player with no seat and a player balance of one blind less 1 smallest unit of DGS fails with `1203 JoinBelowBlind`. The seats, `nextSeatKey` and each balance stay unchanged, and the table sends no `SeatAdded` event. A Join from a player with a balance of exactly one blind succeeds and sends `SeatAdded`. (intent 1, `gameplay/table-flow.md` intent 8)
- [ ] A Join from a player with no balance entry in the ledger fails with `1203 JoinBelowBlind` and changes nothing. (intent 1, `gameplay/table-flow.md` intent 8)
- [ ] A message with an unknown opcode fails with code `0xFFFF` and changes nothing. (intent 1)
- [ ] An `InitTable` from the lobby of the origin with a blind of 0 fails with `1005 BlindZero` and changes nothing. An `InitTable` with a blind of 1 passes this check. A bet of 0 is never legal. (intent 1, `gameplay/round.md` intent 4)
- [ ] An `InitTable` with a turn time of 3600 passes this check. An `InitTable` with a turn time of 3601 fails with `1006 TurnTimeTooLong` and changes nothing. (intent 1)
- [ ] A direct deploy whose ledger holds a balance, a pot or a total above 0 fails with `1004 NotInitialState` and changes nothing. A direct deploy whose deploy data holds a config gives the same result. A direct deploy with the initial state succeeds. (intent 1, principle 2)
- [ ] An `InitTable` from a sender that is not the lobby of the origin fails with `1008 NotLobby`. `get_config()` stays null, and the table sends no `RequestWalletAddress`. This includes a deploy message with the state init of a lobby table and an `InitTable` from a different sender. (intent 1, principle 2)
- [ ] After the table accepts an `InitTable`, a second `InitTable` from the lobby of the origin fails with `1009 AlreadyInitialized`. `get_config()` returns the config of the first `InitTable`. (intent 1)
- [ ] Before the table accepts an `InitTable`, a Join, a Withdraw and a `ResponseWalletAddress` from the jetton master each fail with `1007 NotInitialized` and change nothing. A message with an empty body succeeds and adds its TON to the table balance. (intent 1)
- [ ] A test deploys the state init of a table with an empty body, from a sender that is not the lobby. Each getter returns the values of the initial state. Then an `InitTable` from the lobby of the origin succeeds and stores its config. (intent 1)
- [ ] Two tables with the same origin and different configs in their `InitTable` have the same address. Two tables with the same config and different table indexes have different addresses. (intent 1)
- [ ] The opcode of each message of *Messages* other than the jetton messages, and the event id of each event of *Events*, is the CRC-32 of its struct name. (intent 1)
- [ ] After each step of the invariant fuzz test, a fold of all events since the deploy gives the same seats, balances, pot, round id and upkeep state as the getters. (intent 2)
- [ ] After each step that changes the round id, the player on turn or the turn deadline, the table sends one `UpkeepState` event. Its values equal the values of `get_upkeep_state()`. (intent 2)
- [ ] For each message that *Message checks* gives a TON check (`Join`, `Leave`, `Shoot`, `Pass`, `Timeout`, `Withdraw` and `InitTable`), a test sends it with 1 nanoton less than its minimum TON. The message fails with `NotEnoughTon` and changes nothing. `TransferNotificationForRecipient` and `ResponseWalletAddress` are not in this criterion. (intent 3)
- [ ] For each accepted message other than Withdraw, InitTable, `ResponseWalletAddress` and a transfer notification, the TON balance of the table after the message is not less than before it, less the storage fee of that transaction. The payer gets a `ReturnExcessesBack` message. (intent 3)
- [ ] An accepted `InitTable` sends one `RequestWalletAddress` message to the jetton master. This message carries the TON of the `InitTable` that is left after the reserve, and the table sends no other message. (intent 3)
- [ ] The lobby opens a table. The `ResponseWalletAddress` of the jetton master makes the table send one `TableReady` message to the lobby of the origin, with the table index of the origin and the TON that is left after the reserve. The table sends no message to the jetton master and no `ReturnExcessesBack`. A direct deploy whose origin names an address A as its lobby gives the same result for A. (intent 3)
- [ ] A gas test runs the worst path of each message and checks that the computed minimum TON of that message covers it. (intent 3)
- [ ] A test doubles the gas prices of the fee config of the emulator. The computed minimum TON of each message rises, and a message with the old minimum TON fails with `NotEnoughTon` and changes nothing. (intent 3)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the words `storage fee` and `production`. A test checks this with a text search, with no human step (principles 7 and 8).
- [ ] A CI test checks that `GameTable.tolk` holds only the contract declaration, the imports, the entry points and the getters. (intent 1)
- [ ] `get_version()` returns the version that the lobby wrote in the `InitTable` of the table. (`versioning.md` intent 3)

## Open questions

- When the gate ranks differ, must a Shoot with a choice fail, or does the table ignore the choice? This spec ignores it. `gameplay/round.md` does not set it.
- Can Tolk 1.5 load one reference of the root cell with `lazy` and save it with no rewrite of the other two? The storage layout assumes it.
