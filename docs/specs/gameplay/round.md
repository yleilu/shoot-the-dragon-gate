---
title: Round
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/cards]]"
  - "[[docs/specs/gameplay/table-flow]]"
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/architecture]]"
---

# Round

## Requirements

### Purpose
This spec sets the rules of one round: the gate cards, the bet, the third card, the result, the Pass and the Timeout.

### Intent
1. When the two gate cards have adjacent ranks (for example 5 and 6), the round must have no move, and the turn must pass to the next player. The ace and the king are not adjacent.
2. When the gate ranks differ, a third card with a rank between them must win 1× the bet from the pot. A third card with a rank outside them must lose 1× the bet to the pot. A third card with the rank of a gate card (it hits a post) must lose 2× the bet.
3. When the gate ranks are equal, the player must choose high or low. A correct choice must win 1× the bet. A wrong choice must lose 1× the bet. A third card of the same rank must lose 3× the bet.
4. A bet must be at least one blind and at most the pot. The player balance must cover the worst loss: 2× the bet, or 3× the bet when the gate ranks are equal.
5. The player on turn can send Pass (do not shoot). A Pass must move no money. The pot blind that the player paid for the current pot is the only cost.
6. When the turn time expires, only the maintainer can send Timeout for the player on turn. The table must reject a Timeout before the turn time expires. A Timeout has the effect of a Pass. At the second Timeout in a row for the same player, the player must also leave the seat.
7. When the gate ranks are equal, the table must accept each high or low choice, also a choice that cannot win.

## Design

### Terms

- **Gate cards:** the first two cards of a round.
- **Low gate, high gate:** the lower rank and the higher rank of the two gate cards. The order of the draw has no effect.
- **Post:** the rank of a gate card.
- **Third card:** the card that the table draws after a Shoot.
- **Shoot:** the message of the player on turn that places a bet.
- **Blind:** a fixed jetton amount. It is a parameter of a table.
- **Pass:** the message of the player on turn that ends the turn with no Shoot.
- **Maintainer:** one authenticated address that the operator controls (see `architecture.md` intent 2). The table stores it. Only this address can send Timeout.
- **Timeout:** the message of the maintainer that ends the turn of the player on turn after the turn time expires. A Timeout holds no player address. It acts on the player on turn. It holds the round id of the round that it ends (see `contracts/table.md`).
- **Turn time:** the time that the player on turn has to send Shoot or Pass. It is a parameter of a table.
- **Turn deadline:** the time of the message that draws gate cards that are not adjacent, plus the turn time.
- **Expired:** the turn time is expired when the on-chain time of a message is equal to or later than the turn deadline. The on-chain time is the time of the block that holds the message.
- **Timeout count:** the number of Timeouts in a row for one seated player. The table keeps it in its storage.

### Round steps

Serves intents 1 to 7.

1. The turn of a player starts. The table does the turn start steps of `gameplay/table-flow.md`: a skip, a seat removal, or the pot blind. A skip and a seat removal start no round.
2. The round starts. The table draws the two gate cards (see `gameplay/cards.md`).
3. When the gate ranks are adjacent, the round ends with no move. No money moves after the gate cards. The turn passes to the next player.
4. Else the table stores the turn deadline. Before the turn time expires, the player on turn sends Shoot or Pass. When the gate ranks are equal, Shoot holds the choice high or low. After the turn time expires, only the maintainer can end the turn, with Timeout.
5. After a valid Shoot, the table draws the third card and moves the money of the result. After a valid Pass or Timeout, no money moves.
6. The round ends. The turn passes to the next player (see `gameplay/table-flow.md`).

### Adjacent gates

Serves intent 1.

Two gate ranks are adjacent when they differ by exactly 1. The ace (rank 0) and the king (rank 12) differ by 12, so they are not adjacent.

### Result when the gate ranks differ

Serves intent 2.

| Third card rank `r` | Result |
|---|---|
| low gate < `r` < high gate | The player wins 1× the bet. The bet moves from the pot to the player. |
| `r` < low gate, or `r` > high gate | The player loses 1× the bet. The bet moves from the player to the pot. |
| `r` = low gate, or `r` = high gate | The player loses 2× the bet. 2× the bet moves from the player to the pot. |

### Result when the gate ranks are equal

Serves intents 3 and 7.

Let `g` be the gate rank.

| Choice | Third card rank `r` | Result |
|---|---|---|
| high | `r` > `g` | The player wins 1× the bet. |
| high | `r` < `g` | The player loses 1× the bet. |
| low | `r` < `g` | The player wins 1× the bet. |
| low | `r` > `g` | The player loses 1× the bet. |
| high or low | `r` = `g` | The player loses 3× the bet. |

The table accepts high and low for each gate rank. On equal aces (`g` = 0), no third card is lower than `g`, so low cannot win. On equal kings (`g` = 12), no third card is higher than `g`, so high cannot win. The table accepts these choices too, and the table above gives their result.

### Bet limits

Serves intents 4 and 6.

The table accepts a Shoot only when all these checks pass:

1. The sender is the player on turn.
2. The turn time is not expired.
3. The bet is at least one blind.
4. The bet is at most the pot.
5. When the gate ranks differ, the player balance is at least 2× the bet.
6. When the gate ranks are equal, the player balance is at least 3× the bet, and the Shoot holds a choice. Each choice, high or low, passes this check (intent 7).

The pot is at least the bet, so a win never makes the pot negative. The balance covers the worst loss, so a loss never makes the balance negative. Both checks serve principle 2.

A Shoot that fails a check changes nothing (principle 6). The turn stays with the same player.

### Pass

Serves intents 5 and 6.

A Pass moves no money. The round ends, and the turn passes to the next player. The pot blind that the player paid at the turn start stays in the pot. It is the only cost of the turn.

The table accepts a Pass only when both checks pass:

1. The sender is the player on turn.
2. The turn time is not expired.

The table rejects a Pass from each other sender, the maintainer included. A rejected Pass changes nothing (principle 6).

A Pass moves no money, so the pot check after a Pass always passes (see `gameplay/table-flow.md`).

A Leave from the player on turn applies the effect of a Pass and removes the seat as one step. Then the turn moves to the player after the leaving player in the seat order (see `gameplay/table-flow.md`). The table accepts this Leave also after the turn time expires.

### Timeout

Serves intent 6 and principle 9.

The table accepts a Timeout only when all three checks pass:

1. The sender is the maintainer.
2. The round id of the Timeout is the current round id (see `contracts/table.md`).
3. The turn time is expired.

A Timeout that fails a check changes nothing (principle 6). The time check and the timeout count are on-chain. The maintainer only chooses when to send the message (see `architecture.md`).

A valid Timeout does these things as one step:

1. The table applies the effect of a Pass. No money moves. The round ends.
2. The table adds 1 to the timeout count of the player on turn.
3. When the timeout count is 2, the table also removes the seat of that player. No money moves.
4. The table runs the pot check (see `gameplay/table-flow.md`).
5. The turn moves to the player after that player in the seat order.

After a seat removal, the pot check passes for the same reason as after a Leave (see `gameplay/table-flow.md`).

**In a row.** The timeout count of a player changes only for these events:

- A valid Timeout for that player adds 1.
- A valid Shoot or a valid Pass of that player sets the count to 0.
- A seat removal of that player removes the count.

So a skip, a seat removal at the turn start and a round with adjacent gates do not change the count. The count stays when a pot ends. Two Timeouts are in a row when the player sends no valid Shoot and no valid Pass between them.

**A race at the turn deadline.** A Shoot or a Pass of the player and a Timeout can arrive near the turn deadline. The table processes the first message that it gets. When that message ends the turn, the later message fails its checks and changes nothing. A Timeout that arrives after the next round starts fails the round id check.

## Acceptance criteria

- [ ] For each pair of gate ranks that differ by exactly 1, the round ends with no move, no money moves after the gate cards and the turn passes to the next player. (intent 1)
- [ ] Gate ranks 0 and 12 do not end the round. The player on turn can send Shoot. (intent 1)
- [ ] With gate ranks 3 and 9: a third card of rank 5 wins 1× the bet. Ranks 1 and 11 lose 1× the bet. Ranks 3 and 9 lose 2× the bet. (intent 2)
- [ ] A table-driven test checks each combination of gate ranks and third rank for the result of intent 2. (intent 2)
- [ ] With equal gate ranks 6: high with a third card of rank 8 wins 1×. High with rank 2 loses 1×. Low with rank 2 wins 1×. Low with rank 8 loses 1×. Rank 6 loses 3× for each choice. (intent 3)
- [ ] With equal gate ranks 0 (two aces), a Shoot with the choice low succeeds. A third card of rank 5 loses 1× the bet. A third card of rank 0 loses 3× the bet. (intent 7)
- [ ] With equal gate ranks 12 (two kings), a Shoot with the choice high succeeds. A third card of rank 5 loses 1× the bet. (intent 7)
- [ ] A Shoot with a bet below one blind fails and changes nothing. (intent 4)
- [ ] A Shoot with a bet above the pot fails and changes nothing. (intent 4)
- [ ] A Shoot with a balance below 2× the bet (gate ranks differ) or below 3× the bet (gate ranks equal) fails and changes nothing. (intent 4)
- [ ] A Shoot with a bet of exactly one blind, and a Shoot with a bet of exactly the pot, succeed when the balance covers the worst loss. (intent 4)
- [ ] A Pass from the player on turn before the turn time expires moves no money. The player balance and the pot are unchanged, the round ends and the turn passes. (intent 5)
- [ ] A Pass from a sender that is not the player on turn fails and changes nothing. A Pass from the maintainer fails too. (intent 5)
- [ ] A Timeout from the maintainer before the turn time expires fails and changes nothing. One second before the turn deadline, it fails. At the turn deadline, it succeeds. (intent 6)
- [ ] A Timeout from a sender that is not the maintainer fails and changes nothing, also after the turn time expires. A Timeout from the player on turn fails too. (intent 6)
- [ ] A first Timeout for a player, after the turn time expires, moves no money. The player keeps the seat, and the turn passes to the next player. (intent 6)
- [ ] A second Timeout in a row for the same player moves no money and removes the seat of that player. The turn moves to the player after that player in the seat order. (intent 6)
- [ ] A Timeout for a player, then a valid Shoot or Pass of that player in a later turn, then a Timeout for that player: the player keeps the seat. (intent 6)
- [ ] After the turn time expires, a Shoot and a Pass from the player on turn fail and change nothing. (intent 6)

## Open questions

- How does the table get the maintainer address: from the lobby at the open, or from the deploy data?
