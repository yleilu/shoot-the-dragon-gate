---
title: M3 — Test console on the simulated chain
created: 2026-12-18T23:16:00+08:00
tags:
  - milestone
  - shoot-the-dragon-gate
type: milestone
status: done
---

# M3 — Test console on the simulated chain

## Goal

One person plays a full game on one web page, on a simulated chain in the browser, and shows each rule on demand.

## Scope

1. Create the console in `apps/web` (Vite and shadcn/ui) and the TS wrappers in `packages/contracts-ts`.
2. Run the contracts on `@ton/sandbox` in the browser, with the simulated maintainer, the next-cards control, a chain time that follows real time, and the chain time control.

## Exit criteria

- [x] An automated browser test, with the network blocked, plays a full game on one page of the console in simulated mode. Two players deposit, join, shoot and pass, and one player leaves and withdraws.
- [x] For each intent of `gameplay/round.md` and `gameplay/table-flow.md`, an automated browser test shows the rule on one page in simulated mode, with the next-cards control or the chain time control.
- [ ] Each acceptance criterion of `demo.md` for simulated mode that names an automated test or a search passes in CI, with no human step. — void: the criteria added later belong to P1 and M4

## Out of scope

- Testnet mode and the backend (M4).

## Supersedes

- None.

## Specs

- [[docs/specs/demo]]
- [[docs/specs/repository]]
- [[docs/specs/contracts/test-table]]
