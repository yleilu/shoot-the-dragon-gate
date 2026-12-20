---
title: Table Flow
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/contracts/lobby]]"
---

# Table Flow

## Requirements

### Purpose
This spec sets how players take and leave seats, how the turn moves, and how a pot starts and ends.

### Intent
1. The contract must keep the seats. A player joins with Join and leaves with Leave. The contract never accepts a seat list from a message.
2. Each seated player must pay one blind into the pot one time for each pot. The table charges the blind when the first turn of that player in the pot starts. A player never shoots before the blind of the current pot is paid.
3. When the pot is less than the number of seated players × blind, the pot must end, and the contract must start a new pot at once.
4. A Leave during the turn of that player must be a Pass, then a Leave.
5. When the last player leaves, the pot must stay in the table for the next players.
6. When the turn of a player starts and the balance is less than one blind, the table must skip that turn. The player keeps the seat and can deposit. When the balance is still less than one blind at the next turn of that player, the player must leave the seat automatically.
7. The opener of a table must set the minimum number of players and the maximum number of seats. The contract must accept only a minimum of 2 or more and a maximum of 10 or fewer.
8. The table must reject a Join when the balance of the sender is less than one blind. The rejected Join changes nothing. Intent 6 still applies to a seated player whose balance becomes less than one blind.

## Design

### Terms

- **Seat:** the place of one player in the seat order of a table.
- **Seat order:** the list of seated players that the table keeps in its storage.
- **Pot:** the jetton amount that the players can win in the rounds. A pot starts, has rounds, and ends.
- **Pot blind:** the one blind that a seated player pays into the current pot.
- **Paid player:** a seated player who paid the pot blind of the current pot.
- **Blinds still due:** one blind for each seated player who is not a paid player.
- **Pot check:** the comparison of the pot plus the blinds still due with the number of seated players × blind.
- **Short turn:** a turn of a player that starts when the player balance is less than one blind.
- **Skip:** the result of a short turn. See *Turn start*.
- **Pending skip:** a mark that the table keeps for a player after a skip of that player.
- **Opener:** the sender that opens the table (see `contracts/lobby.md`).
- **Minimum players:** the minimum number of seated players for a turn to start. It is a parameter of a table.
- **Maximum seats:** the maximum number of seated players. It is a parameter of a table.

### Seats

Serves intents 1, 6, 7 and 8, and `gameplay/round.md` intent 6.

The table keeps the seat order in its storage. The table changes the seat order only for these events:

1. A Join adds the sender at the end of the seat order.
2. A Leave removes the sender from the seat order.
3. A second short turn in a row of a player removes the seat of that player (intent 6).
4. A second Timeout in a row for a player removes the seat of that player (`gameplay/round.md` intent 6).

The table identifies a player only by the sender address of a message. A Timeout acts on the player on turn. No message of the table holds a seat list or the address of a different player. The table rejects a Join from a seated player and a Leave from a player with no seat. The table rejects a Join when the number of seated players equals the maximum seats (intent 7).

The table rejects a Join when the player balance of the sender is less than one blind (intent 8). A player deposits before the Join (see `gameplay/money.md`). So each new seat can pay the pot blind at the first turn of that player. No turn start skips a player who joined with no money. A seated player whose balance becomes less than one blind later keeps the seat until the rules of *Turn start* remove it.

### Table parameters

Serves intent 7.

The opener sets the minimum players and the maximum seats in the open message (see `contracts/lobby.md`). GameTable itself rejects these values when it starts:

1. A minimum players value less than 2.
2. A maximum seats value more than 10.
3. A minimum players value more than the maximum seats.

This check also applies when a sender deploys GameTable directly and does not use the lobby. The rejected start fails and changes nothing (principle 6). The lobby check of the same values is only an early check.

### Turn order

Serves `gameplay/round.md` intents 1 and 5, and intents 6 and 7.

The turn moves to the next player in the seat order. After the last player in the seat order, the turn moves to the first player.

When the number of seated players is less than the minimum players, no turn starts. A round that already started ends with the normal rules of `gameplay/round.md`. After it, the turn does not move to a new player. The pot, the paid players and each pending skip stay unchanged.

When a Join makes the number of seated players equal to the minimum players, the turn of the next player in the seat order starts. On a new table, this is the first player in the seat order.

### Turn start

Serves intents 2 and 6.

When the turn of a player starts, the table does these steps before it draws the gate cards:

1. When the player balance is less than one blind and the player has a pending skip, the table removes the seat of the player. No money moves. The turn moves to the next player.
2. When the player balance is less than one blind and the player has no pending skip, the table skips the turn. The table records a pending skip for the player.
3. Else the table removes the pending skip of the player, when there is one. When the player is not a paid player, one blind moves from the player balance to the pot. The player becomes a paid player.
4. The round starts. The table draws the gate cards (see `gameplay/round.md`).

A skip has these effects only:

- The table charges no blind.
- The table draws no gate cards for that player.
- No money moves.
- The player keeps the seat.
- The turn moves to the next player in the seat order.

The table keeps one pending skip at most for each player. A pending skip stays when a pot ends. The table removes a pending skip when a turn of that player starts with a balance of one blind or more, and when the seat of that player is removed. For a pending skip, the next turn of a player is the next turn of that player only. The turns of the other players between them do not count.

A seated player can deposit between two turns (see `gameplay/money.md`). So a player with a pending skip can deposit, pay the pot blind at the next turn and play.

A skip and a seat removal start the turn of the next player in the same message. So one message can skip or remove more than one player. Each player can get at most one skip and one removal in this chain, so the maximum seats limit the chain. The chain also stops when the number of seated players becomes less than the minimum players.

A skip and a seat removal are not rounds. They never lower the pot, and they never raise the blinds still due. So the table does not run the pot check after them.

### Pot life

Serves intents 2, 3 and 5.

1. A new pot starts. No player is a paid player. No blind moves at the start of the pot.
2. Each seated player pays the pot blind when the first turn of that player in the pot starts (see *Turn start*). A skipped turn charges no blind. So the blind is due at the first turn of that player that the table does not skip.
3. The rounds of the pot follow (see `gameplay/round.md`). A later turn of the same player in the pot takes no second pot blind. A Pass moves no money (`gameplay/round.md` intent 5).
4. After each round, the table runs the pot check.
5. When the pot plus the blinds still due is less than the number of seated players × blind, the pot ends, and the table starts a new pot at once (step 1).

A player who joins during a pot is not a paid player. That player pays the pot blind at the start of the first turn of that player in the pot.

The pot check counts the blinds still due. So the check gives the same result as the comparison of the pot with the number of paid players × blind. The blinds still due are not jettons in the pot. They are not a part of the money invariant (principle 2). The pot check moves no money.

When a pot ends, its remaining amount stays in the table. It becomes a part of the new pot.

At the start of a pot, no player is a paid player, so the pot check passes. So a new pot never ends before its first round.

### Leave

Serves intents 4 and 5.

A Leave from a player who is not on turn removes the seat. No money moves.

A Leave from the player on turn does these things as one step:

1. The table applies the effect of a Pass (see `gameplay/round.md`). No money moves.
2. The table removes the seat of the player.

The table accepts this Leave before and after the turn time expires.

Only after this step does the table run the pot check. The player on turn is always a paid player, because the turn start charges the pot blind. The Pass moves no money, so the pot and the blinds still due stay unchanged. The removal of a paid player lowers the number of seated players × blind by one blind. So the pot check after a Leave from the player on turn always passes, and the pot continues.

The Leave moves no money. The pot blind that the leaving player paid at the turn start stays in the pot. It is the only cost of the turn. The leaving player has no later turn, so the leaving player never pays a pot blind after the Leave.

The removal of the seat after a second Timeout in a row has the same effect on the pot check (see `gameplay/round.md`).

After a Leave from the player on turn, the turn moves one time, to the player after the leaving player in the seat order. The table skips no player because of the Leave.

When the last player leaves, the pot amount stays in the table. The players who join later play with that pot.

## Acceptance criteria

- [ ] A Join from address A seats A. A Leave from A removes the seat of A. (intent 1)
- [ ] A Join from address A seats only A, whatever the message body holds. (intent 1)
- [ ] A Join from a seated player fails and changes nothing. A Leave from a player with no seat fails and changes nothing. (intent 1)
- [ ] In a pot with 3 seated players and 5 rounds, each player pays the blind one time. (intent 2)
- [ ] At the start of a pot, no blind moves. Each player pays the pot blind when the first turn of that player in the pot starts, before the table draws the gate cards. (intent 2)
- [ ] A player who joins during a pot pays nothing at Join. The player pays the pot blind of that pot at the start of the first turn of that player. (intent 2)
- [ ] When the pot check fails after a round, a new pot starts at once. No blind moves at its start. Each seated player pays one blind into it at the start of the first turn of that player in the new pot. (intent 3)
- [ ] With 3 seated players, 2 paid players and a pot of 2 blinds after a round, the pot does not end. With 3 paid players and a pot of 2 blinds after a round, the pot ends. (intent 3)
- [ ] A Leave from the player on turn moves no money and removes the seat. The turn moves one time, to the player after the leaving player in the seat order. (intent 4)
- [ ] In a pot with 3 paid players, a Leave from the player on turn changes neither the balance of the leaving player nor the pot. The pot blind that the player paid at the turn start stays in the pot. The pot check after it passes, and the pot continues with 2 players. The next player on turn pays no second pot blind. (intent 4)
- [ ] After the turn time expires, a Leave from the player on turn succeeds, moves no money and removes the seat. (intent 4)
- [ ] After the last player leaves, the pot amount is unchanged. A new player who joins later plays with that pot. (intent 5)
- [ ] When the turn of a player starts with a balance below one blind and no pending skip, the table skips the turn. No blind moves, the table draws no gate cards, no money moves, the player keeps the seat, and the turn moves to the next player. (intent 6)
- [ ] A player with a pending skip who deposits before the next turn of that player pays the pot blind at that turn, and the round starts. The pending skip is removed. (intent 6)
- [ ] A player with a balance below one blind at two turns in a row of that player loses the seat at the second turn. No money moves. (intent 6)
- [ ] A request to open a table with a minimum of 1 player, with a maximum of 11 seats, or with a minimum above the maximum deploys no table. A request with a minimum of 2 and a maximum of 10 deploys a table. (intent 7)
- [ ] A direct deploy of GameTable with a minimum of 1 player or a maximum of 11 seats, with no lobby, does not start a table. The deploy fails and changes nothing. (intent 7)
- [ ] A Join when the number of seated players equals the maximum seats fails and changes nothing. (intent 7)
- [ ] A Join from a player with a balance of one blind less 1 smallest unit of DGS fails and changes nothing. A Join from a player with a balance of exactly one blind seats the player. (intent 8)
- [ ] A Join from a player with a balance of 0 fails and changes nothing. After a deposit of one blind, a Join from the same player seats the player. (intent 8)
- [ ] When the number of seated players is less than the minimum players, no turn starts. A Join that makes the number equal to the minimum starts the turn of the next player. (intent 7)
