---
title: P2 — One-command local demo
created: 2026-12-22T01:08:00+08:00
tags:
  - prd
  - shoot-the-dragon-gate
type: prd
status: draft
---

# P2 — One-command local demo

## Purpose

A viewer is a person who clones the repo to play the game. Today, a game in testnet mode needs testnet TON in 5 player wallets and in the maintainer wallet. The viewer must create and fund each wallet by hand, and that is too much work for a viewer.

The repo already has the three local parts of a full game. They are the sandbox chain behind the toncenter adapter (`packages/sandbox-toncenter`), the backend in workerd and the console in testnet mode. The backend is `apps/backend` with `cf dev --mode fullstack`. The console is `apps/web`. Only the full-stack browser test (`apps/web/playwright.fullstack.config.ts`) starts them together. This PRD makes them one command for a viewer.

## Requirements

- **R1.** One script must start all the local services, and after that the viewer must be able to start to play.
- **R2.** In the local demo, the backend must run on the local machine.
- **R3.** *(proposed)* The command is `bun run demo:local` at the repo root. In a fresh clone, the viewer first does the setup steps of the README. Then the command must start the sandbox chain, the local backend and the console in this order. Each part must wait for the part before it. When all three parts are ready, the command must print the URL of the console. One Ctrl-C must stop all three parts and leave no process of them. Check: after Ctrl-C, no process listens on the three ports of the command.
- **R4.** *(proposed)* The viewer must create no wallet and send no TON or DGS before the first action. When the console opens for the first time, each of the 5 player wallets must already hold TON and DGS. The maintainer wallet must hold TON for Timeouts. Open question 1 selects the mechanism. Check: on a new browser profile, the lobby page shows a TON balance above 0 and a DGS balance above 0 for each player wallet.
- **R5.** *(proposed)* In the local demo, the backend must send each Timeout from the maintainer wallet, as on testnet. The chain time of the sandbox chain follows the wall clock at each request of the backend or the console. So a turn expires in real time, and the console has no chain-time control. The full-stack browser test already checks this flow. It lets a 5 s turn expire. Then the status bar shows the last Timeout as "sent" and then as "confirmed". Check: in the local demo, a turn with no action ends with a Timeout of the backend. The status bar shows "confirmed" with that round id.
- **R6.** *(proposed)* The README must have a section that gives the setup steps and the one command of the local demo. The section must tell the viewer that the local demo needs no testnet TON and no wallet of the viewer.
- **R7.** *(proposed)* CI must run a smoke check of the command with no human step. The check runs `bun run demo:local`, opens the printed URL, and does one action through the page, for example a Deposit with an "ok" reaction. Then the check stops the command with SIGINT. It checks that no process of the three parts runs after that. A failed step makes the CI run fail.

## Non-goals

- A deploy of the contracts or of the backend to TON testnet or to Cloudflare.
- The interaction work of the console UI. P3 holds it.
- A change to simulated mode. Simulated mode stays the console with an in-browser chain and no backend.
- Wallets of real players, for example through TON Connect.

## Supersedes

- None.

## Open questions

1. Which mechanism funds the player wallets of R4?
   - Option 1 (recommended, the least code): the local demo gives the console the fixed funded keys of `packages/sandbox-toncenter/test-keys.json`. The adapter already funds these keys, and the full-stack test already writes them to `localStorage`.
   - Option 2: the adapter gets a faucet endpoint. The console sends the addresses of its own 5 keys to it, and the adapter funds them on the sandbox chain.
2. Is `bun run demo:local` the name of the command?
3. Does the command also run `acton build` and `bun install`, or does the README keep them as setup steps before the command?
4. Can the command use the ports of the full-stack test (8790, 8791 and 4175)? With the same ports, the local demo and `e2e:fullstack` cannot run at the same time.
5. Is the local demo a third mode of the console in `docs/specs/demo.md`, or testnet mode with a local backend?
