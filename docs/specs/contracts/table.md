---
title: GameTable Contract
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/gameplay/table-flow]]"
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/contracts/test-table]]"
---

# GameTable Contract

## Requirements

### Purpose
This spec sets the code-level design of the GameTable contract. The gameplay specs set the rules that GameTable enforces.

### Intent

## Design

### Round id

Serves `gameplay/round.md` intent 6 and `architecture.md` intent 1.

- GameTable stores a round id. It is 0 after the deploy.
- GameTable adds 1 to the round id each time a round starts, when it draws the gate cards (see `gameplay/round.md`).
- The Timeout message holds a round id.
- GameTable rejects a Timeout whose round id is not the current round id. The rejected Timeout changes nothing (principle 6).
- A client reads the round id from a getter and from the event of each round start. The getter name and the event layout are open (see *Open questions*).

So a late Timeout or a second copy of a Timeout fails and changes nothing. It costs the maintainer only a fee.

## Acceptance criteria

## Open questions

- What is the storage layout of GameTable?
- Which opcode does each message get, and how does the `match` statement dispatch the messages?
- Which getters does GameTable have?
- Which events does GameTable send as external out log messages?
- Which integer error code does each failed check get? Tolk errors are integer codes only.
- How does GameTable handle gas and fees?
- How does the shared code stay apart from the contract file? Tolk requires the entry points and the getters in the contract file, and Tolk has no traits.
