---
title: Demo
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/architecture]]"
  - "[[docs/specs/repository]]"
  - "[[docs/specs/versioning]]"
  - "[[docs/specs/testing]]"
  - "[[docs/specs/contracts/test-table]]"
  - "[[docs/specs/gameplay/round]]"
---

# Demo

## Requirements

### Purpose
This spec sets the web test console. With the console, one person plays a whole game and shows it in an interview.

### Intent
1. The demo must be a web test console in which one person controls several player wallets and the maintainer from one page.
2. The console must first run the contracts on a simulated chain inside the browser (`@ton/sandbox`), with no network and no backend.
3. The same console must later run against TON testnet and the backend, with only the chain connection changed.
4. In the simulated-chain mode, the console can set the next cards (through TestGameTable) and move the chain time forward, so that each rule can be shown on demand.

### Mandated mechanism
- **MM1.** The console uses Vite, React, TypeScript, Tailwind CSS 4, shadcn/ui and Jotai, and the Bun workspace — serves intent 1.

## Design

### Terms

- **Console:** the web test console of this spec.
- **Chain connection:** the one module of the console that sends messages to a chain and reads the state from it.
- **Simulated mode:** the console with the chain connection to `@ton/sandbox` in the browser.
- **Testnet mode:** the console with the chain connection to TON testnet and the backend.
- **Custodial test wallet:** a wallet whose key the console holds. The console signs each message of that wallet.
- **Bench player:** a player wallet of the console that has no seat at the table.

### Code location

Serves intent 1.

- The console code is in `apps/web` (see `repository.md`). It is a member of the Bun workspace.
- The console uses the TS wrappers from `packages/contracts-ts` to build each message and to read each getter.
- The console reads the game state only from the events and the getters of the contracts (`architecture.md` intent 4).

### Chain connection

Serves intents 2 and 3.

- Each part of the console sends messages and reads state only through the chain connection.
- The chain connection has two versions: one for simulated mode and one for testnet mode. A change of mode changes only the chain connection.
- The simulated mode version creates a `@ton/sandbox` chain in the browser. It deploys the jetton, GameLobby and TestGameTable on that chain. It uses no network and no backend.
- The testnet mode version sends messages to TON testnet and reads the state as `architecture.md` sets for a client. It uses production GameTable contracts only (principle 3).

### Page layout

Serves intent 1.

The console has one page for each table. The page shows these areas:

1. **Round area:** the gate cards, the third card and the result of the current round.
2. **Seated players:** one row for each seated player, in the seat order.
3. **Bench players:** one row for each bench player.
4. **Maintainer panel:** a panel that stays at the bottom of the page while the page scrolls. See *Maintainer panel*.

Each player row has these parts:

- A balance popover for the jetton balance of the wallet. It holds the action Deposit: a jetton transfer from the wallet to the table (see `contracts/jetton.md`).
- A balance popover for the player balance in the table. It holds the action Withdraw.
- The actions Join, Leave, Shoot and Pass.

The table checks each action, also Deposit and Withdraw (principle 1). The console decides no result.

### Maintainer panel

Serves intents 1, 2 and 3.

- **Simulated mode:** the panel sends Timeout from the maintainer wallet of the console.
- **Testnet mode:** the backend holds the maintainer key and sends each Timeout (`architecture.md`). The panel sends nothing. It shows only the Timeout state of the current turn, for example "Timeout due at <time>", "sent" or "confirmed".

In testnet mode, the panel reads the turn deadline from the contracts. It reads the send state from the backend.

The chain connection of each mode sets this difference. The simulated mode version gives the panel a Timeout send. The testnet mode version gives the panel the Timeout state and no send. The panel code is the same in both modes (intent 3).

### Test controls

Serves intent 4.

In simulated mode only, the console shows two more controls:

- **Next cards:** sends `SetNextCards` to TestGameTable (see `contracts/test-table.md`).
- **Chain time:** moves the time of the `@ton/sandbox` chain forward, for example past the turn deadline before a Timeout.

In testnet mode, the console shows neither control.

### Wallets

Serves intent 1.

- Each player wallet of the console is a custodial test wallet. In simulated mode, the maintainer wallet of the console is a custodial test wallet too. In testnet mode, the console holds no maintainer key.
- A testnet key of the console never holds real funds.

### Hosting

Serves intent 1.

The console is a static app on Cloudflare Workers Static Assets.

### Exceptions to full automation

Serves principle 8.

A game in testnet mode needs testnet TON and a deployed backend. The operator must send TON to the wallets of the console. So this check cannot run with no human step.

## Acceptance criteria

- [ ] One page of the console shows at least two player rows and the maintainer panel. Each row has Join, Leave, Shoot and Pass, and its balance popovers have Deposit and Withdraw. (intent 1)
- [ ] `apps/web/package.json` declares Vite, React, TypeScript, Tailwind CSS 4 and Jotai. `apps/web/components.json` exists for shadcn/ui. `bun install` and the build of `apps/web` succeed at the root. (MM1)
- [ ] With the network blocked, the console in simulated mode plays a full game: two players deposit, join, shoot and pass, and one player leaves and withdraws. (intent 2)
- [ ] A search of `apps/web` finds the `@ton/sandbox` import and each testnet import only in the chain connection module. (intent 3)
- [ ] In simulated mode, the console sets the next cards. The next round shows those cards. (intent 4)
- [ ] In simulated mode, the console moves the chain time past the turn deadline. A Timeout from the maintainer panel then succeeds. (intent 4)
- [ ] In testnet mode, the console shows no next-cards control and no chain-time control. (intent 4)
- [ ] In testnet mode, the maintainer panel has no control that sends a Timeout. It shows the Timeout state of the current turn. (intent 3)

## Open questions

- `@ton/sandbox` and the Acton emulator can differ in small behavior. How does the repo check that the console runs the same contract code that the Acton tests pass?
- How does the console store the custodial test keys?
- Which acceptance checks can run with no human step (principle 8)? The spec must list each UI check that needs a human as an exception with the reason, or name an automated browser test.
- Which backend message gives the maintainer panel the send state of a Timeout ("sent")? The backend API does not set it yet.
