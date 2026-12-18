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
---

# TestGameTable Contract

## Requirements

### Purpose
This spec sets the test build TestGameTable. TestGameTable adds the message `SetNextCards`, which sets a queue of next cards, on top of the code that it shares with GameTable.

### Intent

## Design

## Acceptance criteria

## Open questions

- How much code does each contract file repeat?
- How does a test prove that GameTable rejects `SetNextCards` (principle 3)?
