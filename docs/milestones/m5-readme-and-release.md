---
title: M5 — README and release
created: 2026-12-18T23:16:00+08:00
tags:
  - milestone
  - shoot-the-dragon-gate
type: milestone
status: planned
---

# M5 — README and release

## Goal

The README states each known risk, and the release `v0.1.0` passes CI.

## Scope

1. Write the README, with the heading `## Known risks`.
2. Tag `v0.1.0`.

## Exit criteria

- [ ] The README text checks of `architecture.md`, `gameplay/cards.md` and `contracts/jetton.md` pass in CI. The test of `cards#2` checks the README statement that a validator can predict the cards.
- [ ] The list of the intent check script holds each spec in `docs/specs/`, and the check passes.
- [ ] The CI run on the tag `v0.1.0` passes, with the release tag checks of `versioning.md`.

## Out of scope

- None.

## Supersedes

- None.

## Specs

- [[docs/specs/architecture]]
- [[docs/specs/gameplay/cards]]
- [[docs/specs/contracts/jetton]]
- [[docs/specs/versioning]]
