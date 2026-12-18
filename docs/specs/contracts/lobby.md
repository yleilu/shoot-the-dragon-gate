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

### Open a table

Serves intent 1.

1. The opener sends an open message to the lobby. The message holds the parameters of the table and the TON for the deploy.
2. The lobby checks the parameters. For example, the deck count must be 1 to 15 (`gameplay/cards.md` intent 1). The minimum players must be 2 or more, the maximum seats must be 10 or fewer, and the minimum players must be at most the maximum seats (`gameplay/table-flow.md` intent 7). This check is only an early check. GameTable itself also rejects these values when it starts, also after a direct deploy with no lobby (see `gameplay/cards.md` and `gameplay/table-flow.md`).
3. When a check fails, the lobby deploys nothing and returns the funds to the opener (principle 6).
4. When all checks pass, the lobby sends a deploy message with the state init of a new GameTable. The deploy data of the state init holds the lobby address, the table index and the parameters of the table (see *Table address*). The body of the deploy message is the `InitTable` message of GameTable (see `contracts/jetton.md`, *Wallet discovery*).

### Table address

Serves intent 1.

The address of a contract is the hash of its state init (its code and its deploy data). The settings of a table hold no field that is unique for each table. So two openers with the same parameters would get the same address, and the second deploy would fail. The table index removes this problem:

1. The lobby reads `nextTableIndex` and uses it as the table index of the new table.
2. The lobby puts the lobby address, the table index and the parameters of the table in the deploy data (`contracts/table.md`, *Storage layout*).
3. The lobby adds 1 to `nextTableIndex` in the same transaction that sends the deploy message.
4. The address of the new table is the hash of the state init with that deploy data.

Each table index is used one time, so no two tables have the same address, also with the same parameters.

### Failed deploy

Serves intent 1.

When the deploy message bounces back to the lobby, the lobby returns the funds to the opener. The lobby keeps no TON of a failed deploy, except the fees.

A bounce does not change `nextTableIndex`. The counter goes up only, so the bounce handler stays simple. Another open can run before the bounce arrives, so a decrease of the counter could give one index to two tables. A failed deploy leaves one unused index. This is allowed. A failed check of step 2 of *Open a table* deploys nothing and does not change the counter.

### Lobby funds

Serves principle 2.

The lobby holds no jetton of a player. Player jettons go only to the table wallet (see `gameplay/money.md`).

## Acceptance criteria

- [ ] An open message with valid parameters deploys one GameTable with those parameters. (intent 1)
- [ ] An open message with a parameter that fails a check deploys no table and returns the funds to the opener. (intent 1)
- [ ] When the deploy message bounces, the lobby returns the funds to the opener. (intent 1)
- [ ] Two open messages with the same parameters deploy two tables with different addresses. Both deploys succeed. (intent 1)
- [ ] After a bounced deploy message, `nextTableIndex` has the same value as before the bounce. The next open message uses a table index that no earlier table used. (intent 1)
- [ ] An open message that fails a check of step 2 of *Open a table* does not change `nextTableIndex`. (intent 1)

## Open questions

- Which parameters does the open message hold, and which check does the lobby run on each one?
- How does the lobby link a bounced deploy message to its opener?
