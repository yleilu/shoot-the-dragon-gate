---
title: M1 — Contract core
created: 2026-12-18T23:16:00+08:00
tags:
  - milestone
  - shoot-the-dragon-gate
type: milestone
status: planned
---

# M1 — Contract core

## Goal

GameTable and TestGameTable play the game rules on the Acton emulator. CI proves each rule with a test.

## Scope

1. Create the Acton project and CI. CI runs the tests, the coverage and the check that each intent has a test.
2. Create the shared modules: cards, rules, seats and ledger.
3. Create GameTable and TestGameTable with Join, Leave, the pot blind, Shoot, Pass, Timeout, the skip, and the start and the end of a pot.
4. Create the rule-table tests and the flow tests.

## Exit criteria

- [ ] The intent check script runs on `gameplay/cards.md`, `gameplay/round.md`, `gameplay/table-flow.md` and `contracts/test-table.md` and passes. So each intent of these four specs has a test.
- [ ] `acton test`, run in `contracts/`, passes.
- [ ] The CI run on the last push of this milestone passes.

## Out of scope

- The jetton deposit, the jetton withdraw and GameLobby (M2).
- The invariant fuzz tests, the mutation thresholds and the version checks of CI (M2).

## Supersedes

- None.

## Specs

- [[docs/specs/gameplay/cards]]
- [[docs/specs/gameplay/round]]
- [[docs/specs/gameplay/table-flow]]
- [[docs/specs/contracts/table]]
- [[docs/specs/contracts/test-table]]
- [[docs/specs/testing]]
- [[docs/specs/repository]]
