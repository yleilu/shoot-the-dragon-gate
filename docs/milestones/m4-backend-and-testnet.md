---
title: M4 — Backend and testnet
created: 2026-12-18T23:16:00+08:00
tags:
  - milestone
  - shoot-the-dragon-gate
type: milestone
status: planned
---

# M4 — Backend and testnet

## Goal

The backend sends each Timeout on testnet with no human step, and the console plays a full game on testnet. The console also gets the new behavior of the M4 specs in simulated mode.

## Scope

1. Create `apps/backend` on Cloudflare Workers: the Durable Objects, the wallet object, the Timeout from an alarm, and the WebSocket push.
2. Deploy to testnet.
3. Create testnet mode of the console.
4. *(proposed)* Create the console object and the console channel of the backend (`architecture.md`, *Console object*).
5. *(proposed)* Create the relay check of the player message relay: the target must be a table that GameLobby deployed (`architecture.md`, *Player message relay*).
6. *(proposed)* Keep the requests of the backend to the TON HTTP API at the request rate of `architecture.md`, *TON HTTP API*, *Request rate*.
7. *(proposed)* Send the state message with only the per-table values in its maintainer field (`architecture.md`, *State message*).
8. *(proposed)* Stop the Timeouts of a round after 3 failed Timeouts, and report the state "Timeout failing" in the backend and the console (`architecture.md`, *Timeout scheduling*. `demo.md`, *Maintainer status*).
9. *(proposed)* Show the reaction `C8 OpenNoReply` in the console when an open gets no result before its expiry time, with misuse case 42 (`demo.md`, *Open a table form*, *Reactions*, *Misuse cases*).
10. *(proposed)* Show the table state "not ready" for a table whose version is 0.0.0, in the backend and the console (`versioning.md`, *Checks of the backend*, *Checks of the web client*. `demo.md`, *Table not ready*).
11. *(proposed)* Add the key `backend` to `version.json`, and make the CI check compute the hash of the backend API schema (`versioning.md`, *CI check*).
12. *(proposed)* Create the README text-search tests of the Known risks items for the maintainer, the storage fee, the wallet discovery, and `localStorage` with `TON Connect` (`architecture.md`, `contracts/table.md`, `contracts/jetton.md` and `demo.md`, *Acceptance criteria*).

## Exit criteria

- [ ] The backend tests of `architecture.md` pass in CI, in workerd with a fake TON HTTP API and a fake block time, with no network.
- [ ] A full game runs on testnet in testnet mode of the console. One player does not act, and the deployed backend sends the Timeout with no human step. Exception to principle 8: the live testnet game needs testnet TON and a deployed backend, so it cannot run with no human step.
- [ ] Each acceptance criterion of `demo.md` and `versioning.md` that names an automated test or a search passes in CI with no human step. This includes misuse case 42, the table state "not ready" and the state "Timeout failing".
- [ ] `version.json` holds the key `backend`, and `bun run version-check --base origin/dev` exits 0. `grep -rn 'WIP not final:.*tracked in M4 ' packages/ci-checks` finds nothing.
- [ ] A test checks the text under the README heading `## Known risks` for the words of each README criterion of scope item 12, and the test passes in CI.

## Out of scope

- The contract interface changes of the M4 specs. P1 holds them, and its work runs before the work of M4.

## Supersedes

- M3 §Exit criteria item 3 → the `demo.md` criteria of simulated mode for `C8 OpenNoReply` (misuse case 42) and for no key in `localStorage` after a full game are M4 work, not M3 work. Why: these criteria came with the M4 specs, and all new work of those specs that is not a contract change goes into M4.

## Specs

- [[docs/specs/architecture]]
- [[docs/specs/demo]]
- [[docs/specs/versioning]]
