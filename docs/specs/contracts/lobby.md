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
---

# GameLobby Contract

## Requirements

### Purpose
This spec sets how the GameLobby contract opens GameTable contracts.

### Intent
1. GameLobby must deploy GameTable contracts. When a deploy fails, the lobby must return the funds to the sender that opened the table.

## Design

### Terms

- **Opener:** the sender of the message that asks the lobby to open a table.
- **Funds:** the TON value of the message of the opener, less the fees that the lobby and the deploy spent.
- **Table index:** a whole number that the lobby gives to each table that it opens. The lobby keeps a counter `nextTableIndex` in its storage. The counter starts at 0.
- **Open minimum:** the least TON that an open message must carry. The lobby computes it at run time with the method of `contracts/table.md`, *Gas and fees*. It is the sum of two parts:
  1. The gas fee of the lobby step and the forward fee of the deploy message, at the current fee prices, times the safety factor 1.5. The lobby computes the gas fee from `GAS_OPEN_TABLE` and the forward fee from `DEPLOY_MESSAGE_BITS` and `DEPLOY_MESSAGE_CELLS`.
  2. The minimum TON of an `InitTable`. It already includes the safety factor 1.5, so the lobby does not multiply it again.

  The lobby step removes up to 4 expired pending opens and sends the deploy message. So the open minimum covers the deploy of a table and its first messages.
- **Pending open:** a record that the lobby keeps from the open of a table until a bounce uses it or it expires. It holds the opener, the `queryId` of the open message, the table index and the time of the open. The lobby stores it in the map `pendingOpens`, under the table address.
- **Open order:** a map `openOrder: map<uint64, address>` in the lobby storage. Its key is the table index. Its value is the table address of a pending open. A pending open has one entry in `pendingOpens` and one entry in `openOrder`.
- **Open bounce window:** 86400 seconds. A pending open that is older than this window expires.

### Open a table

Serves intent 1.

1. The opener sends an `OpenTable { queryId: uint64; params: TableParams }` message to the lobby. `queryId` is a number that the opener chooses. `TableParams` holds the blind, the turn time, the deck count, the minimum players and the maximum seats. The message carries the TON for the deploy.
2. The lobby checks the parameters with items 1 to 6 of the start check of GameTable (`contracts/table.md`, *Start check*). The error codes are 1000, 1001, 1002, 1003, 1005 and 1006 (`contracts/table.md`, *Error codes*). Item 7 is not a check of a parameter, so the lobby does not run it. This check is only an early check. GameTable itself also rejects these values when it starts, also after a direct deploy with no lobby (see `gameplay/cards.md` and `gameplay/table-flow.md`).
3. The lobby checks that the TON of the message is at least the open minimum. When it is not, the check fails with code 1800 (`contracts/table.md`, *Error codes*).
4. When a check fails, the lobby deploys nothing and keeps `nextTableIndex`. The lobby sends a `TableOpenRefused { queryId; exitCode }` message to the opener. The message carries the code of the first failed check and the remaining TON, so the opener gets the funds back (principle 6). The lobby sends it also when the open message is not bounceable, because a bounce cannot return the funds of that message.
5. When all checks pass, the lobby removes the expired pending opens (see *Failed deploy*). Then it sends a deploy message with the state init of a new GameTable. The deploy data of the state init holds the origin cell (the lobby address and the table index) and the parameters of the table (see *Table address*). The body of the deploy message is the `InitTable` message of GameTable, with `sendExcessesTo` set to the opener (see `contracts/jetton.md`, *Wallet discovery*). So the table returns the excess TON of its wallet discovery to the opener (`contracts/table.md`, *Gas and fees*). The lobby stores a pending open for the table in the same transaction.

### Table address

Serves intent 1.

The address of a contract is the hash of its state init (its code and its deploy data). The settings of a table hold no field that is unique for each table. So two openers with the same parameters would get the same address, and the second deploy would fail. The table index removes this problem:

1. The lobby reads `nextTableIndex` and uses it as the table index of the new table.
2. The lobby puts the lobby address and the table index in the `origin` cell. It puts that cell and the parameters of the table in the deploy data (`contracts/table.md`, *Storage layout*).
3. The lobby adds 1 to `nextTableIndex` in the same transaction that sends the deploy message.
4. The address of the new table is the hash of the state init with that deploy data.

Each table index is used one time, so no two tables have the same address, also with the same parameters.

### Failed deploy

Serves intent 1.

A bounced deploy message comes from the table address. So the lobby links the bounce to its opener with the pending open:

1. At the open, the lobby stores a pending open in `pendingOpens` under the table address. The pending open holds the opener, the `queryId`, the table index and the time of the open. In the same transaction, the lobby stores the table address in `openOrder` under the table index.
2. When a bounce arrives, the lobby finds the pending open that has the address of the sender of the bounce as its key.
3. When it finds one, the lobby removes it from `pendingOpens`. It removes the entry of `openOrder` that has the table index of the pending open as its key. Then it sends a `TableDeployBounced { queryId }` message to the opener. The message carries the bounced TON, so the opener gets the funds back. The lobby keeps no TON of a failed deploy, except the fees.
4. When it finds none, the lobby changes nothing.

A bounce knows only the table address. So the lobby reads the pending open by the table address, and it finds the `openOrder` entry by the table index in the pending open.

The lobby finds the opener by the address and not by the time of the bounce. So the opener of the bounced table gets the funds, also when another open ran before the bounce arrived.

A pending open that is older than the open bounce window expires. Each open message that passes all checks walks `openOrder` from the smallest table index. It removes up to 4 expired pending opens, each from both maps, before it stores a new one. The walk stops at the first pending open that is inside the open bounce window. This keeps the storage of the lobby small, and it keeps the work of one message limited. A bounce that arrives after the lobby removed the pending open changes nothing.

When an `openOrder` entry names a table address that has no pending open, the walk removes that `openOrder` entry and continues. The walk never fails on such an entry, because a failed walk would block every later open.

The lobby walks `openOrder` and not `pendingOpens`. The key order of `pendingOpens` is the order of the table addresses, and an address order is not a time order. A walk in that order cannot find the oldest pending opens. An attacker could keep 4 fresh pending opens first in key order, so that expired pending opens stay and the map grows without limit. Table indexes rise with time, so the order of `openOrder` is the time order.

A bounce does not change `nextTableIndex`. The counter goes up only, so the bounce handler stays simple. Another open can run before the bounce arrives, so a decrease of the counter could give one index to two tables. A failed deploy leaves one unused index. This is allowed. A failed check of *Open a table* deploys nothing and does not change the counter.

### Lobby funds

Serves principle 2.

The lobby holds no jetton of a player. Player jettons go only to the table wallet (see `gameplay/money.md`).

## Acceptance criteria

- [ ] An open message with valid parameters deploys one GameTable with those parameters. (intent 1)
- [ ] An open message with a parameter that fails one of the items 1 to 6 of the start check deploys no table. The lobby sends `TableOpenRefused` with the code of the check (1000, 1001, 1002, 1003, 1005 or 1006) and the `queryId`, and the opener gets the funds back. (intent 1)
- [ ] A gas test runs the worst path of the lobby step and checks that the computed open minimum covers it and the minimum TON of an `InitTable`. (intent 1)
- [ ] An open message with less TON than the open minimum deploys no table. The lobby sends `TableOpenRefused` with code 1800 and the `queryId`, and the opener gets the funds back. (intent 1)
- [ ] A non-bounceable open message that fails a check also gets the `TableOpenRefused` message with the funds. (intent 1)
- [ ] When the deploy message bounces, the lobby sends `TableDeployBounced` with the `queryId` of the open message to the opener, with the bounced TON. (intent 1)
- [ ] Opener A opens a table, opener B opens a table, and then the deploy of the table of A bounces. Only A gets `TableDeployBounced`. (intent 1)
- [ ] A bounce from an address with no pending open changes nothing and sends nothing. (intent 1)
- [ ] An open message that passes all checks removes up to 4 pending opens that are older than the open bounce window. A pending open that is not older stays. (intent 1)
- [ ] An expired pending open with a larger table address than 4 fresh pending opens is still removed by the next open message that passes all checks. (intent 1)
- [ ] Two open messages with the same parameters deploy two tables with different addresses. Both deploys succeed. (intent 1)
- [ ] After a bounced deploy message, `nextTableIndex` has the same value as before the bounce. The next open message uses a table index that no earlier table used. (intent 1)
- [ ] An open message that fails a check of *Open a table* does not change `nextTableIndex`. (intent 1)
