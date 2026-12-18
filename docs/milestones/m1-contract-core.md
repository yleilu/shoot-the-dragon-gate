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

1. Create the Acton project and CI. CI runs the tests, the coverage, the mutation testing and the check that each intent has a test. The mutation result is only a report: a result below the threshold of `testing.md` does not make the CI run fail.
2. Create the shared modules: cards, rules, seats and ledger.
3. Create GameTable and TestGameTable with Join, Leave, the pot blind, Shoot, Pass, Timeout, the skip, and the start and the end of a pot.
4. Create the rule-table tests and the flow tests.

## Exit criteria

- [ ] The list of the intent check script holds `gameplay/cards.md`, `gameplay/round.md`, `gameplay/table-flow.md` and `contracts/test-table.md`, and the check passes. So each intent of these four specs has a test. The test of `cards#2` covers only the `random()` draw.
- [ ] The CI run reports the share of killed mutants of each game contract. A share below 90% does not make the CI run fail.
- [ ] `acton test`, run in `contracts/`, passes.
- [ ] The CI run on the last push of this milestone passes.

## Out of scope

- The jetton deposit, the jetton withdraw and GameLobby (M2).
- The invariant fuzz tests, the mutation thresholds and the version checks of CI (M2).
- The README statement that `cards#2` needs (M5).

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
