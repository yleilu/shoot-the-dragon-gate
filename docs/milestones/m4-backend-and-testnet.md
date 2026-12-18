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

The backend sends each Timeout on testnet with no human step, and the console plays a full game on testnet.

## Scope

1. Create `apps/backend` on Cloudflare Workers: the Durable Objects, the wallet object, the Timeout from an alarm, and the WebSocket push.
2. Deploy to testnet.
3. Create testnet mode of the console.

## Exit criteria

- [ ] The backend tests of `architecture.md` pass in CI, in workerd with a fake TON HTTP API and a fake block time, with no network.
- [ ] A full game runs on testnet in testnet mode of the console. One player does not act, and the deployed backend sends the Timeout with no human step. Exception to principle 8: the live testnet game needs testnet TON and a deployed backend, so it cannot run with no human step.

## Out of scope

- None.

## Supersedes

- None.

## Specs

- [[docs/specs/architecture]]
- [[docs/specs/demo]]
- [[docs/specs/versioning]]
