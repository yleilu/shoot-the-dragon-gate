---
title: M2 — Money and lobby
created: 2026-12-18T23:16:00+08:00
tags:
  - milestone
  - shoot-the-dragon-gate
type: milestone
status: planned
---

# M2 — Money and lobby

## Goal

Players deposit and withdraw the official jetton, and GameLobby opens tables. CI proves that money is conserved and holds the coverage, mutation and version thresholds.

## Scope

1. Integrate the official jetton: deposit, withdraw, the bounce refund and stray jettons.
2. Create GameLobby: open a table, and refund the sender when the deploy fails.
3. Create the invariant fuzz tests (money is conserved), the mutation thresholds and the versioning CI checks. From this milestone on, a result below a threshold of `testing.md` makes the CI run fail.

## Exit criteria

- [ ] The intent check script adds `gameplay/money.md`, `contracts/jetton.md`, `contracts/lobby.md` and `versioning.md` to its list, and the check passes. So each intent of these four specs has a test.
- [ ] A coverage result or a mutation result below its threshold of `testing.md` makes the CI run fail.
- [ ] The CI coverage check passes: for each game contract, the line coverage is 100% and the branch coverage is 90% or more (`testing.md`, *Coverage*).
- [ ] The CI mutation check passes: for each game contract, 90% or more of the mutants at the critical and major levels are killed (`testing.md`, *Mutation testing*).
- [ ] The CI run on the last push of this milestone passes.

## Out of scope

- The web console and the TS wrappers (M3).
- The backend (M4).

## Supersedes

- None.

## Specs

- [[docs/specs/gameplay/money]]
- [[docs/specs/contracts/jetton]]
- [[docs/specs/contracts/lobby]]
- [[docs/specs/versioning]]
- [[docs/specs/testing]]
