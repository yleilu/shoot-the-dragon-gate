---
title: Shoot the Dragon's Gate Principles
created: 2026-12-18T21:25:00+08:00
tags:
  - principle
  - shoot-the-dragon-gate
type: principle
---

# Shoot the Dragon's Gate Principles

## 1. The contract is the only authority

The contracts must enforce every game rule and every balance change on-chain. Off-chain code never decides a game result or a balance.

**Why:** A player must not need to trust a server.

## 2. Money is conserved

The sum of all player balances and the pot must always equal the jetton amount that the table has accepted through a deposit notification, less the amount that it has withdrawn. Jettons that reach the table wallet with no accepted notification belong to no player and never enter a balance or the pot.

**Why:** A difference means that money was lost or created.

## 3. Test code never ships

A production contract must never contain a test-only message, getter or state.

**Why:** A test hook in production lets any sender choose the cards.

## 4. Every rule has a test

Each spec intent must have at least one automated test that fails when the rule breaks.

**Why:** The repo claims that the rules are correct. Only tests support that claim.

## 5. Tests are deterministic

A test must give the same result on every run. It never depends on the network, the wall clock or a random seed that the test does not set.

**Why:** A flaky test in a live demo destroys trust in all the other tests.

## 6. A failed action changes nothing

A message that fails a check must leave all balances and the game state unchanged, and must return the funds of the sender.

**Why:** A partial update on TON cannot be rolled back later.

## 7. Known risks are written down

Each known security limit must be stated in the README, together with the fix for a production version.

**Why:** A reviewer finds a hidden risk anyway, and a stated risk shows judgment.

## 8. Full automation

Every check that shows the system is correct must run with no human step. A check that cannot run with no human step must be listed as an exception in the spec that owns it, together with the reason.

**Why:** A human step gets skipped or forgotten, and a skipped check proves nothing.

## 9. An idle player never stops the game

A player who does not act must never stop the game for the other players. After the turn time expires, the table must accept a message that ends the turn of that player.

**Why:** One absent player must not lock the pot and the seats of all the other players.
