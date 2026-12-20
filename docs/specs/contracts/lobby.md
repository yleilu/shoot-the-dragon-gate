---
title: GameLobby Contract
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/contracts/table]]"
  - "[[docs/specs/gameplay/cards]]"
  - "[[docs/specs/contracts/jetton]]"
  - "[[docs/specs/architecture]]"
---

# GameLobby Contract

## Requirements

### Purpose
This spec sets how the GameLobby contract opens GameTable contracts.

### Intent
1. GameLobby must deploy GameTable contracts. The lobby must return the funds to the sender that opened the table when a deploy fails, and the excess TON when the open succeeds.

## Design

### Terms

- **Opener:** the sender of the message that asks the lobby to open a table.
- **Funds:** the TON value of the message of the opener, less the fees that the lobby and the deploy spent.
- **Table index:** a whole number that the lobby gives to each table that it opens. The lobby keeps a counter `nextTableIndex` in its storage. The counter starts at 0.
- **Table address:** the address of the table of a table index. It depends only on the lobby address and the table index (see *Table address*).
- **Open minimum:** the least TON that an open message must carry. The lobby computes it at run time with the method of `contracts/table.md`, *Gas and fees*. It is the sum of two parts:
  1. The gas fee of the lobby step and the forward fee of the deploy message, at the current fee prices, times the safety factor 1.5. The lobby computes the gas fee from `GAS_OPEN_TABLE` and the forward fee from `DEPLOY_MESSAGE_BITS` and `DEPLOY_MESSAGE_CELLS`.
  2. The minimum TON of an `InitTable` (`contracts/jetton.md`, *InitTable TON*). It already includes the safety factor 1.5, so the lobby does not multiply it again.

  The lobby step removes up to 4 expired pending opens and sends the deploy message. The minimum TON of an `InitTable` covers each later step up to the `TableReady` step of the lobby. So the open minimum covers the whole open of a table.
- **Pending open:** a record that the lobby keeps from the open of a table until a `TableReady` or a bounce uses it, or until it expires. It holds the opener, the `queryId` of the open message, the table index and the time of the open. The lobby stores it in the map `pendingOpens`, under the table address.
- **Open order:** a map `openOrder: map<uint64, address>` in the lobby storage. Its key is the table index. Its value is the table address of a pending open. A pending open has one entry in `pendingOpens` and one entry in `openOrder`.
- **Open bounce window:** 86400 seconds. A pending open that is older than this window expires.
- **Open table:** a table of the lobby whose getter `get_table_wallet()` returns an address (see *Table list*).

### Open a table

Serves intent 1.

1. The opener sends an `OpenTable { queryId: uint64; params: TableParams }` message to the lobby. `queryId` is a number that the opener chooses. `TableParams` holds the blind, the turn time, the deck count, the minimum players and the maximum seats. The message carries the TON for the deploy.
2. The lobby checks the parameters with items 1 to 6 of the start check of GameTable (`contracts/table.md`, *Start check*). The error codes are 1000, 1001, 1002, 1003, 1005 and 1006 (`contracts/table.md`, *Error codes*). Item 7 is not a check of a parameter, so the lobby does not run it. This check is only an early check. GameTable itself also rejects these values in its `InitTable`, also after a direct deploy with no lobby (see `gameplay/cards.md` and `gameplay/table-flow.md`).
3. The lobby checks that the TON of the message is at least the open minimum. When it is not, the check fails with code 1800 (`contracts/table.md`, *Error codes*).
4. When a check fails, the lobby deploys nothing and keeps `nextTableIndex`. The lobby sends a `TableOpenRefused { queryId; exitCode }` message to the opener. The message carries the code of the first failed check and the remaining TON, so the opener gets the funds back (principle 6). The lobby sends it also when the open message is not bounceable, because a bounce cannot return the funds of that message.
5. When all checks pass, the lobby removes the expired pending opens (see *Failed deploy*). Then it sends a deploy message with the state init of a new GameTable. The deploy data of the state init holds only the origin (the lobby address and the table index) and the initial state (see *Table address*). The body of the deploy message is the `InitTable` message of GameTable. `InitTable` holds the config of the table: the parameters of the open message, and the version, the jetton master and the maintainer of the lobby (`contracts/table.md`, *Init*). The lobby stores a pending open for the table in the same transaction.
6. The table sends `TableReady` to the lobby after it knows its table wallet (`contracts/jetton.md`, *Wallet discovery*). The lobby returns the excess TON to the opener (see *Table ready*).

### Table address

Serves intent 1 and `architecture.md` intent 4.

The address of a contract is the hash of its state init (its code and its deploy data). The deploy data of a table holds only the origin and the initial state. The config of the table is not in the deploy data: the table gets it from `InitTable`. So the address of a table depends only on the lobby address and the table index:

1. The lobby reads `nextTableIndex` and uses it as the table index of the new table.
2. The lobby puts the lobby address and the table index in the origin. It puts the origin and the initial state in the deploy data (`contracts/table.md`, *Storage layout*).
3. The lobby adds 1 to `nextTableIndex` in the same transaction that sends the deploy message.
4. The address of the new table is the hash of the state init with that deploy data.

Each table index is used one time, so no two tables have the same address, also with the same parameters.

The getter `get_table_address(index)` computes the table address of a table index with the same steps 2 and 4. It needs no other value. So the indexes from 0 to `nextTableIndex` − 1 give the address of each table that the lobby deployed (see *Table list*).

The address does not depend on the parameters, so it does not protect them. The table protects them with the sender check of `InitTable` (`contracts/table.md`, *Init*). That section also sets why a front-run deploy of the next table index cannot change the parameters or use the index.

### Table ready

Serves intent 1 and `architecture.md` intent 4.

The table sends `TableReady { tableIndex: uint64 }` to the lobby of its origin, with no bounce, when it stores its table wallet (`contracts/jetton.md`, *Wallet discovery*, step 4). The message carries the TON that is left from `InitTable`. The lobby handles it with these steps:

1. The lobby checks that the sender is the table address of `tableIndex`. When it is not, the check fails with code 1801 (`contracts/table.md`, *Error codes*) and changes nothing. After this check, the handler never throws.
2. The lobby finds the pending open that has the address of the sender as its key.
3. When it finds one, the lobby removes it from `pendingOpens` and removes the entry of `openOrder` that has its table index as key. It sends the event `TableOpened` with the `queryId`, the opener, the table index and the table address. It reserves its TON balance from before the message. It sends the rest to the opener with the body `ReturnExcessesBack { queryId }` of the jetton (`0xd53276db`), with the `queryId` of the open. It sends this message with the mode that ignores errors, so a failed refund never fails the step.
4. When it finds none, the pending open expired. The lobby sends the event `TableOpened` with no opener, a `queryId` of 0, the table index and the table address. The TON of the message stays in the lobby.

Only the code of GameTable sends `TableReady`, and only after an accepted `InitTable` and an accepted `ResponseWalletAddress`. The check of step 1 rejects each other sender. So the lobby sends `TableOpened` only for a table that exists and knows its table wallet. Each table sends `TableReady` one time at most, because the table rejects each later `ResponseWalletAddress` (`contracts/jetton.md`, *Wallet discovery*).

The opener gets the excess TON from the lobby and not from the table. The lobby has the opener in the pending open. So the table needs no field for the address of the opener.

### Failed deploy

Serves intent 1.

A bounced deploy message comes from the table address. So the lobby links the bounce to its opener with the pending open:

1. At the open, the lobby stores a pending open in `pendingOpens` under the table address. The pending open holds the opener, the `queryId`, the table index and the time of the open. In the same transaction, the lobby stores the table address in `openOrder` under the table index.
2. When a bounce arrives, the lobby finds the pending open that has the address of the sender of the bounce as its key.
3. When it finds one, the lobby removes it from `pendingOpens`. It removes the entry of `openOrder` that has the table index of the pending open as its key. Then it sends a `TableDeployBounced { queryId }` message to the opener. The message carries the bounced TON, so the opener gets the funds back. The lobby keeps no TON of a failed deploy, except the fees.
4. When it finds none, the lobby changes nothing.

A bounce knows only the table address. So the lobby reads the pending open by the table address, and it finds the `openOrder` entry by the table index in the pending open.

The lobby finds the opener by the address and not by the time of the bounce. So the opener of the bounced table gets the funds, also when another open ran before the bounce arrived.

A pending open ends in one of three ways: a `TableReady` removes it (see *Table ready*), a bounce removes it, or it expires. A pending open that is older than the open bounce window expires. Each open message that passes all checks walks `openOrder` from the smallest table index. It removes up to 4 expired pending opens, each from both maps, before it stores a new one. The walk stops at the first pending open that is inside the open bounce window. This keeps the storage of the lobby small, and it keeps the work of one message limited. A bounce that arrives after the lobby removed the pending open changes nothing.

When an `openOrder` entry names a table address that has no pending open, the walk removes that `openOrder` entry and continues. The walk never fails on such an entry, because a failed walk would block every later open.

The lobby walks `openOrder` and not `pendingOpens`. The key order of `pendingOpens` is the order of the table addresses, and an address order is not a time order. A walk in that order cannot find the oldest pending opens. An attacker could keep 4 fresh pending opens first in key order, so that expired pending opens stay and the map grows without limit. Table indexes rise with time, so the order of `openOrder` is the time order.

A bounce does not change `nextTableIndex`. The counter goes up only, so the bounce handler stays simple. Another open can run before the bounce arrives, so a decrease of the counter could give one index to two tables. A failed deploy leaves one unused index. This is allowed. The table address of that index has no open table, so the table list skips it (see *Table list*). A failed check of *Open a table* deploys nothing and does not change the counter.

### Table list

Serves `architecture.md` intent 4.

A client lists the open tables of the lobby with the getters only:

1. The client reads `get_next_table_index()`.
2. For each index from 0 to that value − 1, the client reads `get_table_address(index)`.
3. For each table address, the client reads `get_table_wallet()` of the table. An index is in the list when this getter returns an address.

A table address with no account, with no code or with no table wallet is not an open table. This includes the index of a failed deploy and the index of an open that waits for its `TableReady`. A table stores its table wallet and sends `TableReady` in the same transaction. So a table is an open table exactly when its `TableReady` was sent.

A client can also follow the event `TableOpened` (see *Events*). Each `TableOpened` names one open table. A client that folds these events after a first read with the getters gets the same list.

### Messages

Serves intent 1.

Each message is a Tolk struct with a 32-bit opcode. The opcode is the CRC-32 of the struct name (`contracts/table.md`, *Messages*). `ReturnExcessesBack` keeps the opcode of the jetton.

| Message | Direction | Fields |
|---|---|---|
| `OpenTable` | Opener to lobby | `queryId: uint64`, `params: TableParams` |
| `TableReady` | Table to lobby | `tableIndex: uint64` |
| `TableOpenRefused` | Lobby to opener | `queryId: uint64`, `exitCode: uint16` |
| `TableDeployBounced` | Lobby to opener | `queryId: uint64` |
| `ReturnExcessesBack` | Lobby to opener | `queryId: uint64` (jetton v2.1 layout) |

A message with an empty body adds its TON to the lobby balance. A message with an unknown opcode fails with code `0xFFFF` and changes nothing.

### Events

Serves `architecture.md` intent 4.

The lobby sends each event as an external out message with `createExternalLogMessage`. The event id is the CRC-32 of the struct name, the same as an opcode.

| Event | Fields | Sent when |
|---|---|---|
| `TableOpened` | `queryId: uint64`, `opener: address?`, `tableIndex: uint64`, `table: address` | The lobby accepts a `TableReady` (see *Table ready*). `opener` is null and `queryId` is 0 when the pending open expired. |

### Getters

Serves intent 1, `architecture.md` intent 4 and `versioning.md` intent 3.

| Getter | Returns |
|---|---|
| `get_version()` | MAJOR, MINOR and PATCH as three integers (`versioning.md`, *Contract version*). |
| `get_next_table_index()` | `nextTableIndex`: the table index of the next open. |
| `get_table_address(index: int)` | The table address of that table index (see *Table address*). It returns an address for each index, also for an index that the lobby did not use yet. |
| `get_pending_opens()` | The map `pendingOpens`. |

### Lobby funds

Serves principle 2.

The lobby holds no jetton of a player. Player jettons go only to the table wallet (see `gameplay/money.md`).

## Acceptance criteria

- [ ] An open message with valid parameters deploys one GameTable with those parameters. `get_config()` of the table returns them. (intent 1)
- [ ] An open message with a parameter that fails one of the items 1 to 6 of the start check deploys no table. The lobby sends `TableOpenRefused` with the code of the check (1000, 1001, 1002, 1003, 1005 or 1006) and the `queryId`, and the opener gets the funds back. (intent 1)
- [ ] A gas test runs the worst path of the lobby step and checks that the computed open minimum covers it and the minimum TON of an `InitTable`. (intent 1)
- [ ] An open message with exactly the open minimum completes the whole open: the table stores its table wallet, the lobby sends `TableOpened`, and the opener gets `ReturnExcessesBack` with the `queryId` of the open. (intent 1, `contracts/table.md` intent 3)
- [ ] An open message with less TON than the open minimum deploys no table. The lobby sends `TableOpenRefused` with code 1800 and the `queryId`, and the opener gets the funds back. (intent 1)
- [ ] A non-bounceable open message that fails a check also gets the `TableOpenRefused` message with the funds. (intent 1)
- [ ] When the deploy message bounces, the lobby sends `TableDeployBounced` with the `queryId` of the open message to the opener, with the bounced TON. (intent 1)
- [ ] Opener A opens a table, opener B opens a table, and then the deploy of the table of A bounces. Only A gets `TableDeployBounced`. (intent 1)
- [ ] A bounce from an address with no pending open changes nothing and sends nothing. (intent 1)
- [ ] An open message that passes all checks removes up to 4 pending opens that are older than the open bounce window. A pending open that is not older stays. (intent 1)
- [ ] An expired pending open with a larger table address than 4 fresh pending opens is still removed by the next open message that passes all checks. (intent 1)
- [ ] Two open messages with the same parameters deploy two tables with different addresses. Both deploys succeed. (intent 1)
- [ ] Two open messages with different parameters get the table indexes 0 and 1. `get_table_address(0)` and `get_table_address(1)` return the addresses of the two tables. `get_table_address(2)` returns the address that the next open deploys to. (intent 1, `architecture.md` intent 4)
- [ ] After a bounced deploy message, `nextTableIndex` has the same value as before the bounce. The next open message uses a table index that no earlier table used. (intent 1)
- [ ] An open message that fails a check of *Open a table* does not change `nextTableIndex`. (intent 1)
- [ ] After a successful open, the lobby gets one `TableReady` from the table. The lobby removes the pending open from `pendingOpens` and from `openOrder`. It sends one `TableOpened` event with the `queryId`, the opener, the table index and the table address. The opener gets one `ReturnExcessesBack` with the `queryId`, and the TON balance of the lobby after the step is not less than before it, less the storage fee of that transaction. (intent 1, `contracts/table.md` intent 3)
- [ ] A `TableReady` from an address that is not the table address of its `tableIndex` fails with code 1801 and changes nothing. The lobby sends no `TableOpened` event and no `ReturnExcessesBack`. A `TableReady` from the table address of a different table index gives the same result. (`architecture.md` intent 4)
- [ ] A test lets the pending open of a table expire before the table sends `TableReady`. The lobby sends `TableOpened` with no opener and a `queryId` of 0, and sends no `ReturnExcessesBack`. (`architecture.md` intent 4)
- [ ] A sender deploys the state init of the next table index before the open: one time with an empty body, and one time with an `InitTable` that holds other parameters. Then the opener opens a table with that index. The open succeeds, `get_config()` of the table returns the parameters of the opener, and the lobby sends the event `TableOpened` with that opener. (intent 1, `contracts/table.md` intent 1)
- [ ] After two successful opens and one bounced deploy, the steps of *Table list* give the two open tables and skip the index of the bounced deploy. A fold of the `TableOpened` events gives the same two tables. (`architecture.md` intent 4)
