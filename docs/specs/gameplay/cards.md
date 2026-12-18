---
title: Cards
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/contracts/test-table]]"
---

# Cards

## Requirements

### Purpose
This spec sets the card values, the card ranks, the shoe of a table and the source of each card draw.

### Intent
1. A card rank must equal the card value (0 to 51) modulo 13. The ace must be the lowest rank (0). The king must be the highest rank (12). A table must use 1 to 15 decks. The table must reshuffle all decks when fewer than half of the cards remain.
2. The table must draw cards with the on-chain `random()`. The README must state that a validator can predict these cards.

## Design

### Terms

- **Card value:** an integer from 0 to 51 that identifies one card of one deck.
- **Rank:** the card value modulo 13.
- **Shoe:** all cards of all decks of a table that the table did not draw since the last reshuffle.
- **Deck count:** the number of decks of a table.

### Card value and rank

Serves intent 1.

The rank of a card is its card value modulo 13. The ranks have these names:

| Rank | Name |
|---|---|
| 0 | ace |
| 1 to 9 | 2 to 10 |
| 10 | jack |
| 11 | queen |
| 12 | king |

The suit of a card has no effect on a round result. Only the rank has an effect.

### Deck count

Serves intent 1.

The deck count is a parameter of a table. GameTable itself rejects a deck count outside 1 to 15 when it starts. This check also applies when a sender deploys GameTable directly and does not use the lobby. The rejected start fails and changes nothing (principle 6).

The lobby checks the deck count before it deploys a table (see `contracts/lobby.md`). This lobby check is only an early check.

### Shoe and reshuffle

Serves intent 1.

1. A full shoe holds the deck count × 52 cards.
2. A draw removes the drawn card from the shoe. The table never draws a card that is not in the shoe.
3. Before the table draws the two gate cards of a round, it counts the cards in the shoe.
4. When fewer than half of the cards of a full shoe remain, the table reshuffles: the shoe becomes full again.

The table reshuffles only before the gate cards of a round. So a round never reshuffles between its gate cards and its third card.

### Draw source

Serves intent 2.

The table draws each card with the on-chain `random()`. Each card in the shoe has the same chance. Only the test build TestGameTable can set the next cards (see `contracts/test-table.md`).

A validator can predict the result of `random()`. The README has a heading `## Known risks`. The text under that heading states this limit and the fix for a production version (principle 7).

## Acceptance criteria

- [ ] For each card value from 0 to 51, the rank is the value modulo 13. Value 0 and value 13 have rank 0 (ace). Value 12 and value 51 have rank 12 (king). (intent 1)
- [ ] A table with 1 deck and a table with 15 decks start. A request for a table with 0 decks or with 16 decks deploys no table. (intent 1)
- [ ] A direct deploy of GameTable with 0 decks or with 16 decks, with no lobby, does not start a table. The deploy fails and changes nothing. (intent 1)
- [ ] A table with 1 deck reshuffles before the round that starts with fewer than 26 cards in the shoe. It does not reshuffle before a round that starts with 26 or more cards. (intent 1)
- [ ] No draw gives a card that the shoe does not hold. (intent 1)
- [ ] With a fixed emulator seed that the test sets, GameTable draws the card sequence that the test recorded for that seed. With a different seed, GameTable draws a different card sequence. (intent 2)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the string `random()` and the word `production`. A test checks this with a text search, with no human step (principle 8). (intent 2)

## Open questions

- Which fix for a production version does the README name for the predictable cards (principle 7)?
