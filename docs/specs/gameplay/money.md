---
title: Money
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/contracts/jetton]]"
  - "[[docs/specs/gameplay/table-flow]]"
---

# Money

## Requirements

### Purpose
This spec sets how jettons go into a table, move inside it and go out of it.

### Intent
1. Players must deposit and bet with a jetton (TEP-74).
2. A seated player cannot withdraw. The player must Leave first.

## Design

### Terms

- **Table jetton:** the one jetton that a table accepts.
- **Table wallet:** the jetton wallet of the table for the table jetton.
- **Player balance:** the jetton amount that the table keeps for one player.
- **Accepted deposit:** a transfer notification from the table wallet that the table adds to a player balance.

### Deposit

Serves intent 1.

A player deposits with a TEP-74 jetton transfer to the table. The table wallet then sends a transfer notification to the table. The table adds the amount to the player balance of the sender of the transfer. `contracts/jetton.md` owns the check of the notification and the refund path.

The table credits no notification that does not come from the table wallet (principle 1). A seated player can deposit.

### Bets inside the table

Serves intent 1.

A blind, a bet and a result move jetton amounts between player balances and the pot inside the table storage. They send no jetton transfer. A Pass and a Timeout move no money. Only a deposit and a withdraw move jettons between wallets.

TON pays only the fees. TON is never a game amount.

### Withdraw

Serves intent 2.

A player with no seat sends Withdraw with an amount. The table checks that the amount is at most the player balance. Then the table removes the amount from the player balance and sends a jetton transfer of that amount from the table wallet to the player.

The table rejects a Withdraw from a seated player. The rejected Withdraw changes nothing (principle 6).

When the jetton transfer of a Withdraw fails and bounces to the table, the table adds the amount back to the player balance. `contracts/jetton.md` owns this path.

### Money invariant

Serves intents 1 and 2.

After each message, the sum of all player balances and the pot equals the sum of all accepted deposits, less the sum of all withdrawn amounts (principle 2).

Jettons that reach the table wallet with no accepted deposit belong to no player. The table never adds them to a player balance or to the pot.

## Acceptance criteria

- [ ] A deposit of amount X through a TEP-74 transfer adds X to the player balance of the sender. (intent 1)
- [ ] A transfer notification that does not come from the table wallet adds nothing to a player balance. (intent 1)
- [ ] A blind, a Pass, a bet and a result send no jetton transfer. (intent 1)
- [ ] A Withdraw from a seated player fails and changes nothing. (intent 2)
- [ ] After a Leave, a Withdraw of the full player balance sends that amount to the jetton wallet of the player, and the player balance becomes 0. (intent 2)
- [ ] A Withdraw of more than the player balance fails and changes nothing. (intent 2)
- [ ] After each message of each money test, the sum of all player balances and the pot equals the sum of all accepted deposits, less the sum of all withdrawn amounts. (intents 1 and 2)
- [ ] A jetton transfer to the table wallet with no accepted deposit changes no player balance and does not change the pot. (intent 1)
