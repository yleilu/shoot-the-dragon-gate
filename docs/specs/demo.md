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
1. The demo must be a web test console in which one person controls several player wallets from one page. The page never controls the maintainer.
2. The console must first run the contracts on a simulated chain inside the browser (`@ton/sandbox`), with no network and no backend.
3. The same console must later run against TON testnet and the backend, with only the chain connection changed.
4. In the simulated-chain mode, the console can set the next cards (through TestGameTable) and move the chain time forward, so that each rule can be shown on demand.
5. In simulated mode, the console must fund each player wallet with TON and DGS when the simulated chain starts. The tester can add more TON and DGS to each player wallet by hand with a faucet.
6. The lobby page and each table page must show the status of the maintainer: its TON balance and whether it can pay for a Timeout. In simulated mode, the tester can add TON to the maintainer wallet with a faucet.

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
- **Simulated maintainer:** a part of the chain connection of simulated mode that acts as the backend does. It holds the maintainer wallet of the simulated chain and sends each Timeout. The page cannot reach it.
- **Chain time:** the time of the `@ton/sandbox` chain in simulated mode. Each transaction on that chain uses the chain time as its block time.
- **Tick:** one update of the chain time from the browser clock.
- **Time offset:** the total amount by which the chain time control moved the chain time ahead of the browser clock.
- **DGS:** the table jetton that the console uses (see `gameplay/money.md`).
- **Start funding:** the TON and the DGS that the chain connection of simulated mode gives each player wallet, and the TON that it gives the maintainer wallet, when the simulated chain starts.
- **Timeout reserve:** the TON that the maintainer wallet needs to send one Timeout. It is the minimum TON of a Timeout (`MIN_TON_TIMEOUT` in `contracts/contracts/fees.tolk`, 0.06 TON) plus 0.01 TON for the fees of the maintainer wallet. The 0.01 TON is a design value of the console.
- **Maintainer status:** the address of the maintainer wallet, its TON balance, the number of Timeouts that it sent, and its state: ok, low or too low (see *Maintainer status*).

### Code location

Serves intent 1.

- The console code is in `apps/web` (see `repository.md`). It is a member of the Bun workspace.
- The console uses the TS wrappers from `packages/contracts-ts` to build each message and to read each getter.
- The console reads the game state only from the events and the getters of the contracts (`architecture.md` intent 4).

### Chain connection

Serves intents 2, 3, 5 and 6.

- Each part of the console sends messages and reads state only through the chain connection.
- The chain connection has two versions: one for simulated mode and one for testnet mode. A change of mode changes only the chain connection.
- The simulated mode version creates a `@ton/sandbox` chain in the browser. It deploys the jetton, GameLobby and TestGameTable on that chain. It uses no network and no backend.
- The simulated mode version holds the simulated maintainer (see *Simulated maintainer*).
- After the deploy, the simulated mode version gives each player wallet its start funding. It adds 10 TON to the player wallet. It mints 200 DGS through the jetton master to the jetton wallet of that player. It also adds 1 TON to the maintainer wallet. A test can set a smaller TON amount for the maintainer wallet. These amounts are design values of the console, not rules of the contracts.
- The testnet mode version sends messages to TON testnet and reads the state as `architecture.md` sets for a client. It uses production GameTable contracts only (principle 3).
- The testnet mode version reads the address of the maintainer wallet and the number of Timeouts that it sent from the backend. It reads the TON balance of that wallet from TON testnet.

### Chain time

Serves intents 2, 3 and 4, and principle 9.

In simulated mode, the chain time follows real time. So a turn expires in simulated mode in the same way as on testnet.

1. The chain connection of simulated mode keeps a time offset. At the start, the time offset is 0.
2. About every second, the chain connection runs a tick. A tick sets the chain time to the browser clock plus the time offset.
3. A tick never moves the chain time back. When the browser clock plus the time offset is before the current chain time, the tick keeps the current chain time.
4. The chain connection runs one send or one tick at a time. A tick never runs during the send of a message.
5. After each tick, the simulated maintainer reads the upkeep state (see *Simulated maintainer*).

When the player on turn does not act, the chain time reaches the turn deadline in real time. Then the simulated maintainer sends the Timeout, as the backend does on testnet.

The browser can delay a tick, for example in a hidden tab. The next tick sets the chain time from the browser clock again. So the chain time is equal to real time again after that tick.

The chain time control (see *Test controls*) works as follows:

1. The tester chooses an amount of time.
2. The control adds that amount to the time offset.
3. The control runs a tick at once. So the chain time moves forward by that amount.
4. Each later tick uses the new time offset. So the chain time never moves back after a move.

The control only moves the chain time. It sends no message and no Timeout.

The chain connection reads the browser clock through one clock function. It runs the ticks through one timer. A test replaces both with a fake clock and a fake timer. So a test of the chain time does not depend on the wall clock (principle 5).

### Page layout

Serves intents 1, 5 and 6.

The console has one lobby page and one page for each table.

The lobby page shows these areas:

1. **Tables:** a list of the tables of the lobby. Each entry opens the page of that table.
2. **Open a table:** a form that sends `OpenTable` to GameLobby (see `contracts/lobby.md`). When the lobby refuses the open, the form shows the `TableOpenRefused` code. See *Open a table form*.
3. **Open log:** a list of each `OpenTable` request that the console sent, with its result.
4. **Player wallets:** one row for each player wallet, with its TON balance and its DGS balance. In simulated mode, each row also has the faucet buttons (see *Test controls*).
5. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the maintainer status (see *Maintainer status*).

The lobby checks each open (principle 1). The console decides no result.

The page of a table shows these areas:

1. **Round area:** the gate cards, the hit card, the pot and the result of the current round. To the right of the cards and the pot, the area shows the seat ring:
   - The seat ring is a ring in the shape of a pill.
   - The ring shows only the seated players, in the seat order. It shows no empty seat.
   - The player on turn is at the top of the ring. The other seated players follow clockwise, in the turn order.
   - When the pointer is on a player of the ring, the ring shows the player balance in the table, the pot blind that the player paid or that is due, and the Timeout count of the player.

   The round area shows no turn deadline. The on-turn card and the status bar show it.
2. **Seated players:** one row for each seated player, in the seat order.
3. **Bench players:** one row for each bench player.
4. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the Timeout state of the current turn and the maintainer status. See *Timeout status* and *Maintainer status*.

Each player row has these parts:

- A balance popover for the jetton balance of the wallet. It holds the action Deposit: a jetton transfer from the wallet to the table (see `contracts/jetton.md`).
- A balance popover for the player balance in the table. It holds the action Withdraw.
- The actions Join, Leave, Shoot and Pass.

The table checks each action, also Deposit and Withdraw (principle 1). The console decides no result.

### Open a table form

Serves intent 1.

- The form offers four turn times: 5 s, 15 s, 30 s and 60 s. These are design values of the console. The table accepts a turn time up to 3600 s (`contracts/table.md`, *Start check*).
- The open message carries the open minimum of the lobby (`MIN_TON_OPEN_TABLE` in `contracts/contracts/lobby-handlers.tolk`, 0.03 TON). The lobby uses this TON for the deploy (`contracts/lobby.md`, *Open a table*).
- The console adds this TON to the open message by itself. The form shows no TON amount and no gas amount.

### Timeout status

Serves intents 1, 2 and 3.

The page never controls the maintainer. The page has no control that sends a Timeout, in each mode.

- **Simulated mode:** the simulated maintainer sends each Timeout (see *Simulated maintainer*).
- **Testnet mode:** the backend holds the maintainer key and sends each Timeout (`architecture.md`).

For the current turn, the status bar of a table page shows the Timeout state, for example "Timeout due at <time>", "sent" or "confirmed". It reads the turn deadline from the contracts. It reads the send state from the chain connection. In testnet mode, the chain connection reads the send state from the backend. In simulated mode, it reads the send state from the simulated maintainer.

The chain connection gives the status bar the Timeout state and no send, in each mode. So the status bar code is the same in both modes (intent 3).

### Maintainer status

Serves intents 1, 3 and 6.

The status bar of the lobby page and of each table page shows the maintainer status:

- The address of the maintainer wallet.
- The TON balance of the maintainer wallet.
- The number of Timeouts that the maintainer sent.
- The state of the maintainer:
  - **ok:** the balance is at least 10 times the Timeout reserve.
  - **low:** the balance is at least the Timeout reserve and less than 10 times the Timeout reserve.
  - **too low:** the balance is less than the Timeout reserve. The maintainer cannot send a Timeout.

The factor 10 is a design value of the console.

Each Timeout costs the maintainer wallet TON. The Timeout carries the minimum TON of a Timeout. The table returns the unused part (`contracts/table.md`, *Gas and fees*). The gas and the fees stay spent.

The chain connection gives the status bar the maintainer status, in each mode:

- **Simulated mode:** the chain connection reads the maintainer status from the simulated maintainer and the simulated chain. The status bar shows the maintainer faucet (see *Test controls*).
- **Testnet mode:** the chain connection reads the maintainer status of the maintainer wallet of the backend (see *Chain connection*). The status bar shows no faucet.

### Simulated maintainer

Serves intents 1, 2, 4 and 6, and principle 9.

The simulated maintainer is in the chain connection of simulated mode. It acts as the backend does (`architecture.md`, *Timeout flow*):

1. After each transaction on the simulated chain and after each tick, it reads the upkeep state of the table through the upkeep interface (`contracts/table.md`). A move of the chain time control also runs a tick (see *Chain time*).
2. When a turn waits and the chain time is at or after the turn deadline, it reads the TON balance of the maintainer wallet. When the balance is at least the Timeout reserve, it sends a Timeout from the maintainer wallet of the simulated chain. The Timeout holds the current round id and carries the minimum TON of a Timeout.
3. The table checks this Timeout as it checks each Timeout (`gameplay/round.md` intent 6).

When the balance is less than the Timeout reserve, the simulated maintainer sends no Timeout. The turn stays expired, and the game waits. The tester can press the maintainer faucet (see *Test controls*). The faucet transfer is a transaction on the simulated chain. So after this transaction, or after the next tick, the simulated maintainer reads the upkeep state again and sends the Timeout.

The page has no control of the simulated maintainer. The chain connection gives the page no send of a Timeout and no access to the maintainer wallet. The maintainer faucet only adds TON to the maintainer wallet. It does not decide when a Timeout goes.

In simulated mode, a turn expires in one of two ways. In both ways, only the simulated maintainer sends the Timeout:

- The player on turn does not act, and the chain time reaches the turn deadline in real time.
- The tester moves the chain time past the turn deadline with the chain time control, for a timeout on demand (intent 4).

### Test controls

Serves intents 4, 5 and 6.

In simulated mode only, the console shows three more controls:

- **Next cards:** sends `SetNextCards` to TestGameTable (see `contracts/test-table.md`).
- **Chain time:** moves the chain time forward by an amount that the tester chooses, for example past the turn deadline (see *Chain time*). It sends no message.
- **Faucet:** two buttons in each player wallet row of the lobby page, "+10 TON" and "+100 DGS". "+10 TON" adds 10 TON to that player wallet on the simulated chain. "+100 DGS" mints 100 DGS through the jetton master to the jetton wallet of that player. These amounts are design values of the console, not rules of the contracts. The faucet sends no message to a table.

  The faucet also covers the maintainer wallet. The status bar of the lobby page and of each table page has the button "Faucet +10 TON". It adds 10 TON to the maintainer wallet on the simulated chain. This amount is a design value of the console. The maintainer faucet sends TON only. It gives the page no access to the maintainer key and no send of a Timeout.

In testnet mode, the console shows none of these controls.

### Wallets

Serves intent 1.

- Each player wallet of the console is a custodial test wallet.
- In simulated mode, the maintainer wallet is a wallet of the simulated chain. Only the simulated maintainer sends messages from it. The page has no access to it. A TON transfer into the wallet, for example from the maintainer faucet, is not access to it.
- In testnet mode, the console holds no maintainer key.
- A testnet key of the console never holds real funds.

### Hosting

Serves intent 1.

The console is a static app on Cloudflare Workers Static Assets.

### Exceptions to full automation

Serves principle 8.

A game in testnet mode needs testnet TON and a deployed backend. The operator must send TON to the wallets of the console and to the maintainer wallet of the backend. So this check cannot run with no human step.

## Acceptance criteria

- [ ] One page of the console shows at least two player rows and the status bar. Each row has Join, Leave, Shoot and Pass, and its balance popovers have Deposit and Withdraw. (intent 1)
- [ ] In each mode, the page has no control that sends a Timeout or another message of the maintainer. A search of the page components of `apps/web` finds no build of a Timeout message. The search finds it only in the simulated maintainer of the chain connection. (intent 1)
- [ ] `apps/web/package.json` declares Vite, React, TypeScript, Tailwind CSS 4 and Jotai. `apps/web/components.json` exists for shadcn/ui. `bun install` and the build of `apps/web` succeed at the root. (MM1)
- [ ] With the network blocked, the console in simulated mode plays a full game: two players deposit, join, shoot and pass, and one player leaves and withdraws. (intent 2)
- [ ] A search of `apps/web` finds the `@ton/sandbox` import and each testnet import only in the chain connection module. (intent 3)
- [ ] In simulated mode, the console sets the next cards. The next round shows those cards. (intent 4)
- [ ] A test of the chain connection of simulated mode uses a fake clock and a fake timer. The test moves the fake clock forward 1 s at a time. After each tick, the chain time equals the fake clock plus the time offset. (intent 2)
- [ ] The same test then moves the fake clock back 10 s. After the next tick, the chain time is unchanged. (intent 2)
- [ ] An automated browser test with a fake browser clock starts a turn in simulated mode. No player acts. One second before the turn deadline, the simulated maintainer sent no Timeout. (intent 2)
- [ ] The same test moves the fake clock to the turn deadline. Within two ticks, the simulated maintainer sends a Timeout with the current round id, and the Timeout succeeds. The status bar shows the Timeout state "confirmed", and the turn moves to the next player. (intent 2, principle 9)
- [ ] An automated browser test in simulated mode moves the chain time past the turn deadline with the chain time control. The chain connection records no message from the control. The simulated maintainer then sends a Timeout with the current round id, and the Timeout succeeds. The status bar shows the Timeout state "confirmed", and the turn moves to the next player. (intent 4)
- [ ] A test of the chain connection with a fake clock moves the chain time forward 60 s with the chain time control. After each later tick, the chain time equals the fake clock plus 60 s. (intent 4)
- [ ] In testnet mode, the console shows no next-cards control and no chain-time control. (intent 4)
- [ ] In simulated mode, each player wallet holds TON and DGS after the simulated chain starts. A press of "+10 TON" raises the TON balance of that wallet. A press of "+100 DGS" raises its DGS balance by 100. In testnet mode, the lobby page shows no faucet buttons. (intent 5)
- [ ] In testnet mode, the status bar shows the Timeout state of the current turn from the turn deadline and the send state of the backend. (intent 3)
- [ ] An automated browser test in simulated mode sets the start funding of the maintainer wallet below the Timeout reserve. The test lets a turn expire. Two ticks after the turn deadline, the simulated maintainer sent no Timeout, the turn is still expired, and the status bar shows the state "too low". After one press of "Faucet +10 TON", the simulated maintainer sends a Timeout with the current round id, and the Timeout succeeds. The lobby page and the table page each show the address, the TON balance, the Timeout count and the state of the maintainer. (intent 6)

## Open questions

- `@ton/sandbox` and the Acton emulator can differ in small behavior. How does the repo check that the console runs the same contract code that the Acton tests pass?
- How does the console store the custodial test keys?
- Which acceptance checks can run with no human step (principle 8)? The spec must list each UI check that needs a human as an exception with the reason, or name an automated browser test.
- Which backend message gives the status bar the send state of a Timeout ("sent"), the address of the maintainer wallet and the number of Timeouts that it sent? The backend API does not set them yet.
