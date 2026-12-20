---
title: P1 — Contract interface update
created: 2026-12-20T21:58:00+08:00
tags:
  - prd
  - shoot-the-dragon-gate
type: prd
status: draft
---

# P1 — Contract interface update

## Purpose

The M4 specs change the interface of GameLobby and GameTable. This PRD holds the work that makes the contracts, the generated wrappers, `packages/contracts-ts` and the console in simulated mode agree with the current contract specs. Its work runs before the work of M4, so that the backend and testnet mode use the final interface. One implementation plan can hold this PRD and M4, with the work of this PRD first.

## Requirements

- **R1.** *(proposed)* The address of a lobby table must depend only on the lobby address and the table index. The getter `get_table_address(index)` of GameLobby must return that address with no other value, and `get_next_table_index()` must return the next table index (`contracts/lobby.md`, *Table address*, *Getters*).
- **R2.** *(proposed)* GameTable must get its config only from `InitTable { config }`. It must accept that message only from the lobby of its origin and only one time. Before init, each other message with a body must fail with `1007 NotInitialized`. The codes `1008 NotLobby` and `1009 AlreadyInitialized` must reject a wrong sender and a second `InitTable` (`contracts/table.md`, *Init*, *Start check*, *Error codes*).
- **R3.** *(proposed)* When the table stores its table wallet, it must send `TableReady` to the lobby of its origin with the excess TON. The lobby must reject a sender that is not the table address of `tableIndex` with `1801 NotLobbyTable`. On an accepted `TableReady`, the lobby must remove the pending open, send the event `TableOpened` and return the excess TON to the opener with `ReturnExcessesBack` (`contracts/lobby.md`, *Table ready*, *Events*. `contracts/jetton.md`, *Wallet discovery*).
- **R4.** *(proposed)* GameTable must have the getter `get_origin()`. Before init, `get_config()` must return null, `get_version()` must return 0, 0 and 0, and `get_shoe()` must return a full shoe size of 0 (`contracts/table.md`, *Getters*).
- **R5.** *(proposed)* GameTable and GameLobby must compute each minimum TON at run time from the gas constants and the fee config (config parameters 21 and 25), times the safety factor 1.5. The open minimum of the lobby must apply the factor 1.5 to its own part only, and add the minimum TON of an `InitTable` with no second factor. The lobby must hold the constants `GAS_OPEN_TABLE`, `DEPLOY_MESSAGE_BITS` and `DEPLOY_MESSAGE_CELLS` (`contracts/table.md`, *Gas and fees*. `contracts/jetton.md`, *InitTable TON*. `contracts/lobby.md`, *Terms*).
- **R6.** *(proposed)* TestGameTable must use the new storage root and the new deploy data. In a contract test, the origin of a test table must name a test address as its lobby, and that address must send `InitTable` and get `TableReady` (`contracts/test-table.md`, *Deploys*).
- **R7.** *(proposed)* The generated wrappers in `contracts/wrappers/` and `packages/contracts-ts/src/gen/` must follow the new interface. `packages/contracts-ts` must compute each minimum TON with the same constants and the same fee prices as the contracts.
- **R8.** *(proposed)* The console in simulated mode must work on the new interface with no new behavior. It must list the lobby tables with the steps of `contracts/lobby.md`, *Table list*. It must deploy the test table with the origin of `demo.md`. It must compute each minimum TON from the config of the simulated chain.
- **R9.** *(proposed)* `version.json` must store the computed hashes of GameLobby and GameTable, and keep the version 0.1.0 because no release tag exists (`versioning.md`, *CI check*). The hash `upkeep` must not change, because the upkeep interface is frozen.
- **R10.** *(proposed)* Each check in this list must pass with no human step:
  1. `cd contracts && acton test` exits 0. The tests include each acceptance criterion of `contracts/lobby.md`, `contracts/table.md`, `contracts/jetton.md` and `contracts/test-table.md` that tests a change of R1 to R6. The README criteria of these specs are not in this check.
  2. `bun run web:test`, `bun run checks:test` and `bun run typecheck` exit 0.
  3. The bun test of `demo.md` for the lobby table list in simulated mode passes. The test opens two tables through GameLobby and sends one refused open.
  4. The test of `demo.md` that doubles the gas prices of the simulated chain passes.
  5. `bun run --cwd apps/web e2e` exits 0.
  6. `bun run intent-check`, `bun run abi-check` and `bun run version-check --base origin/dev` exit 0.
  7. The CI run on the last push of this PRD passes, with the coverage thresholds and the mutation thresholds of `testing.md`.
  8. `grep -rn 'initPayer' contracts/contracts contracts/tests packages/contracts-ts/src apps/web/src` finds nothing, and `grep -n 'sendExcessesTo' contracts/contracts/table-messages.tolk` finds nothing.

## Non-goals

- The backend, the deploy to testnet and testnet mode of the console. M4 holds them.
- New console behavior: the reaction `C8 OpenNoReply` with misuse case 42, and the table state "not ready". M4 holds them.
- The `backend` hash in `version.json` and its CI check. M4 holds them.
- The README text-search tests of the Known risks items. M4 holds them.

## Supersedes

- M3 §Exit criteria item 3 → the two `demo.md` criteria of simulated mode for the lobby table list from the getters and for the doubled gas prices are P1 work, not M3 work. Why: these criteria test the new contract interface, and the work of the contract changes goes into one PRD that runs first.

## Open questions

- Can an Acton test change the gas prices of the fee config of the emulator? The criterion of `contracts/table.md` that doubles the gas prices needs it. When Acton cannot do it, R10 item 1 cannot pass for that criterion.
