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
7. Each table event that changes a seat or a turn (a skip, a seat removal, a Timeout and a round with adjacent gates) must leave a trace in the console that the tester can see. Each prediction that the console rolls back must also leave such a trace, and that trace must tell the tester the reason.
8. Each unexpected result of an action of the tester should show a reaction on the page, so that the tester understands that the action is wrong. Preferably, the reaction also tells the tester why. Automated tests must check the unpredicted uses of the console and their behavior.
9. One script must start all the local services, and after that the viewer must be able to start to play.
10. The on-turn card must show one player only: the player of its shown screen. The card never shows a state or a message of a different player. Examples are the countdown, the expired turn and the Timeout of the player on turn on the chain.
11. The player on turn on the chain must never get a Timeout because a waiting screen shows on the on-turn card. While a waiting screen shows, the console must show the countdown of that turn outside the card.
12. The console must handle each state of each control and each data area: loading, empty, error, pending, offline and ideal. No state shows a blank page, a false value or a control with no end state.
13. In testnet mode, the console must show the prediction of a state message at once, with a pending mark on each predicted value. When the chain confirms the prediction, the console must remove the mark. When the backend rolls back the prediction, the console must return to the confirmed state.
14. After a predicted Timeout or a predicted turn pass, the on-turn card must move on at once. The "Timed out" overlay of a predicted Timeout shows the pending mark, and its button works at once. The predicted turn of the next player shows the pending mark and an estimated countdown: the send time of the predicted message plus the turn time. It shows no gate cards, no bet controls, no Pass and no Shoot until the confirmed `RoundStarted` event of that turn.
15. Until the chain confirms a predicted change, the console must send no action whose chain check depends on that change. The console disables each such action with a hint that names the wait. After a rollback, the action follows the confirmed state.

### Mandated mechanism
- **MM1.** The console uses Vite, React, TypeScript, Tailwind CSS 4, shadcn/ui and Jotai, and the Bun workspace — serves intent 1.
- **MM2.** The tests of intent 8 use a list of misuse cases, with one test for each case. They are not random tests (monkey tests) — serves intent 8.
- **MM3.** The adjacent-gates card keeps its button "No move, next round", and the card waits for a click of the tester — serves intents 7 and 11.

## Design

### Terms

- **Console:** the web test console of this spec.
- **Chain connection:** the one module of the console that sends messages to a chain and reads the state from it.
- **Simulated mode:** the console with the chain connection to `@ton/sandbox` in the browser.
- **Testnet mode:** the console with the chain connection to a TON chain and the backend. The chain is TON testnet, or the sandbox chain of the local demo.
- **Local demo:** testnet mode with the backend, a `@ton/sandbox` chain and the console on the local machine. One command starts all three (see *Local demo*).
- **Sandbox chain:** the `@ton/sandbox` chain of the local demo. The toncenter adapter of `packages/sandbox-toncenter` answers for it as the TON HTTP API (`architecture.md`).
- **Fixed test keys:** the keys of `packages/sandbox-toncenter/test-keys.json`: 5 player keys and one maintainer key. They are fixed test values in the repo, and they hold no real funds.
- **Viewer:** a person who runs the local demo from a clone of the repo. In the console, a viewer is a tester.
- **Custodial test wallet:** a wallet whose key the console holds. The console signs each message of that wallet.
- **Bench player:** a player wallet of the console that has no seat at the table.
- **Simulated maintainer:** a part of the chain connection of simulated mode that acts as the backend does. It holds the maintainer wallet of the simulated chain and sends each Timeout. The page cannot reach it.
- **Chain time:** the time of the `@ton/sandbox` chain in simulated mode. Each transaction on that chain uses the chain time as its block time.
- **Tick:** one update of the chain time from the browser clock.
- **Time offset:** the total amount by which the chain time control moved the chain time ahead of the browser clock.
- **Block interval:** in simulated mode, the time from one block of the simulated chain to the next block. The URL parameter `?blockMs=` sets it (see *Blocks*).
- **Block:** one step of the simulated chain when the block interval is above 0. In one block, the chain connection runs each message that waits for that block, at one block time (see *Blocks*).
- **Trace:** the external message of one send and each transaction that follows from it on the simulated chain.
- **Message hop:** one message of a trace and the transaction that runs it. The message is the external message of the send, an internal message or a bounce.
- **Finality block:** the block after the block of the last transaction of a trace. The action of that trace gets its result at its finality block (see *Blocks*).
- **DGS:** the table jetton that the console uses (see `gameplay/money.md`).
- **Start funding:** the TON and the DGS that the chain connection of simulated mode gives each player wallet, and the TON that it gives the maintainer wallet, when the simulated chain starts.
- **Timeout reserve:** the TON that the maintainer wallet needs to send one Timeout. It is the minimum TON of a Timeout plus 0.01 TON for the fees of the maintainer wallet. The minimum TON of a Timeout follows the fee prices of the chain (`contracts/table.md`, *Gas and fees*). The 0.01 TON is a design value of the console.
- **Maintainer status:** the address of the maintainer wallet, its TON balance, the number of Timeouts that it sent, its last Timeout, and its state: ok, low, too low, connecting, lost contact or Timeout failing (see *Maintainer status*).
- **Player name:** the label that the console gives each player wallet. The page shows a player by this label.
- **Wallet balance:** the DGS balance of the jetton wallet of a player wallet.
- **Balance readout:** the text of a player row that shows the TON balance of the player wallet, the wallet balance and the player balance of that player (see *Page layout*).
- **Move DGS buttons:** the button group of a player row with the buttons "Deposit" and "Withdraw". Each button opens the Move DGS popover (see *Page layout*).
- **Move DGS popover:** the popover of a player row that sends a Deposit or a Withdraw (see *Move DGS popover*).
- **Seat button:** the one action button of a player row. It shows Join for a player with no seat and Leave for a seated player (see *Page layout*).
- **Direction:** the choice of the Move DGS popover between Deposit (wallet to table) and Withdraw (table to wallet).
- **On-turn card:** the card on a table page that follows the player on turn. It shows the readouts of that player and holds the bet controls, Pass and Shoot (see *On-turn card*).
- **Max bet:** the largest bet that the bet limits of `gameplay/round.md` allow for the player on turn (see *On-turn card*).
- **Shoe copy:** the copy of the shoe of a table that the console keeps from the events of the table (see *Shoe copy*).
- **Next cards control:** the test control that sets the cards of the next round (see *Next cards control*).
- **Queue copy:** the copy of the next-card queue of the test table that the console keeps (see *Next cards control*).
- **Waiting turn:** a turn of a table whose gate cards are drawn and whose hit card is not drawn. It waits for a Shoot, a Pass, a Timeout or a Leave of the player on turn.
- **Filler:** the one extra card that the console puts first in a `SetNextCards` list during a waiting turn, so that the waiting turn draws it as its hit card (see *Next cards control*).
- **Screen:** one view of the on-turn card (see *On-turn card*). It is the turn of the player on turn, an adjacent-gates card, a Timeout overlay or a removal screen.
- **Screen player:** the player of a screen. For the turn screen, it is the player of the shown turn. For a waiting screen, it is the player of the round, the Timeout or the seat removal of that screen.
- **Turn screen:** the screen of the on-turn card that shows the shown turn, with the readouts, the bet controls, Pass and Shoot. For a predicted turn, it shows the readouts only (see *Predictions*).
- **Live turn:** the shown turn while a waiting screen shows on the on-turn card.
- **Turn countdown:** the time from the chain time to the turn deadline of a waiting turn, in the form "<s> s left". For a predicted turn, it is the time to the estimated deadline, in the form "≈ <s> s left" (see *Round area* and *Predictions*).
- **Table channel:** in testnet mode, the WebSocket of a table that carries its state messages (`architecture.md`, *State message*).
- **Start view:** the view that the page shows before the console script runs (see *Page layout*).
- **Waiting screen:** an adjacent-gates card, a "Timed out" overlay or a removal screen. Each one waits for a click of the tester (see *On-turn card*).
- **Removal screen:** the screen of the on-turn card that shows a seat removal at a turn start (see *On-turn card*).
- **Skip mark:** the mark on the row of a seated player who has a pending skip (`gameplay/table-flow.md`, *Turn start*). See *Page layout*.
- **Test handle:** the object that the chain connection of simulated mode gives the browser tests. A test reads the state through it: the same snapshot that the page shows. A test can also read the number of the current block. It can also read the block of each message that the chain connection records. A test can also send `SetNextCards` through it, with no control of the page. A test can also stop each message of an open after the deploy message of the lobby, so that the lobby gets no reply from the table (see *Misuse cases*, case 42).
- **Lag line:** the line at the top of the on-turn card that tells the tester that the card is behind the chain (see *On-turn card*).
- **Test table:** the one TestGameTable that the chain connection of simulated mode deploys directly, with no lobby, when the simulated chain starts (see *Chain connection*).
- **Lobby table:** a GameTable that GameLobby opened.
- **Reaction:** the text that the console shows next to a control after an action of that control (see *Reactions*).
- **Refusal:** an action that a contract or the console does not accept. A refused action changes nothing.
- **Console refusal:** a refusal that the console makes before the send. The console sends no message for it (see *Reactions*).
- **Why line:** the line of a reaction that tells the tester why the action is refused or changes nothing, with the current values.
- **Fix line:** the line of a reaction that tells the tester the action that fixes the refusal.
- **Value slot:** a name in angle brackets in a text of *Error texts*, for example `<balance>`. The console puts the current value in its place.
- **Wallet fee reserve:** 0.01 TON. The TON that a player wallet keeps for its own fees when it sends a message. It is a design value of the console.
- **Misuse case:** one wrong or unusual use of a control of the console, with the reaction that the console must show (see *Misuse cases*).
- **Prediction:** the prediction field of a state message: the predicted copy and the list of predicted messages (`architecture.md`, *Predictions*). Only testnet mode has predictions.
- **Predicted message:** a Timeout, a Pass or a Leave in the list of the prediction. The chain did not confirm it yet (`architecture.md`, *Terms*).
- **Predicted copy:** the copy of the table state of the prediction. Its turn has no gate cards and no turn deadline (`architecture.md`, *Terms*).
- **Confirmed copy:** the copy of the table state of a state message, from the events and the getters of the contracts.
- **Shown copy:** the predicted copy while the state message holds a prediction, else the confirmed copy. In simulated mode, the shown copy is always the state of the chain.
- **Shown turn:** the turn of the shown copy.
- **Predicted turn:** a shown turn that comes from the predicted copy and is not the turn of the confirmed copy.
- **Estimated deadline:** the send time of the last predicted message that ends a round, plus the turn time of the table (see *Predictions*).
- **Pending mark:** the status tag "pending" on a value that comes from the predicted copy (see *Predictions*).
- **Removed prediction:** a predicted message that the backend removed, with its outcome, confirmed or rolled back, and the reason of a rollback (`architecture.md`, *Predictions*).
- **Rollback:** a removed prediction with the outcome rolled back.
- **Rollback line:** the line of the round area that tells the tester about the last rollback (see *Predictions*).
- **Rolled-back entry:** the entry of the round history for a rollback (see *Round area*).

### Code location

Serves intent 1.

- The console code is in `apps/web` (see `repository.md`). It is a member of the Bun workspace.
- The console uses the TS wrappers from `packages/contracts-ts` to build each message and to read each getter.
- The console reads the game state only from the events and the getters of the contracts (`architecture.md` intent 4). In testnet mode, it also shows the prediction of the state message. The prediction never changes a value of the confirmed copy.

### Chain connection

Serves intents 2, 3, 5, 6, 9, 12 and 13.

- Each part of the console sends messages and reads state only through the chain connection.
- The chain connection has two versions: one for simulated mode and one for testnet mode. A change of mode changes only the chain connection.
- The simulated mode version creates a `@ton/sandbox` chain in the browser. It deploys the jetton and GameLobby on that chain. It uses no network and no backend.
- The simulated mode version also deploys the test table directly, with the deploy data of a table: the initial state of `contracts/table.md` and an empty next-card queue (`contracts/test-table.md`, *Deploys*). So the start check of the test table passes (`contracts/table.md`, *Start check*, check 7). The origin of the test table names the deploy wallet as its lobby: the wallet that deploys the jetton, GameLobby and the test table on the simulated chain. The deploy wallet sends the `InitTable` with the config of the test table (`contracts/table.md`, *Init*).
- The config of the test table names the maintainer wallet of the simulated chain as its maintainer. So the simulated maintainer can send a Timeout to the test table.
- The test table has 1 deck. A test can set other table parameters.
- GameLobby deploys only GameTable code. So each lobby table has no `SetNextCards`, and only the test table has a next-card queue.
- The simulated mode version reads the lobby table list with the getters of GameLobby, with the steps of `contracts/lobby.md`, *Table list*. It reads the list again after each send to GameLobby. It reads the open result of an open from the messages and the events of that send: `TableOpenRefused`, `TableDeployBounced` or the event `TableOpened`, each with the `queryId` of the open.
- The simulated mode version holds the simulated maintainer (see *Simulated maintainer*).
- The simulated mode version runs the trace of each send in blocks at the block interval (see *Blocks*). The URL parameter `?blockMs=` sets the block interval.
- After the deploy, the simulated mode version gives each player wallet its start funding. It adds 10 TON to the player wallet. It mints 200 DGS through the jetton master to the jetton wallet of that player. It also adds 1 TON to the maintainer wallet. A test can set a smaller TON amount for the maintainer wallet and for a player wallet. These amounts are design values of the console, not rules of the contracts.
- The testnet mode version signs each player message in the browser and sends the signed BOC to the relay of the backend (`architecture.md`, *Player message relay*). It uses production GameTable contracts only (principle 3).
- The testnet mode version reads the data of a table from the state messages of the table object of that table (`architecture.md`, *State message*), as `architecture.md` sets for a client. This includes the two Timeout values of the table (see *Timeout status*). From the maintainer field, it reads only the last Timeout of the table and the state Timeout failing. It reads the other parts of the maintainer status only from the console messages. From the recent events of the state messages, it reads the round history of the table page (*Round area*). From the refused transactions of the state messages, it reads the refusals of the actions of the console (see *Reactions*). From the prediction field and the removed predictions of the state messages, it reads the prediction and the rollbacks (see *Predictions*).
- The testnet mode version reads the lobby table list, the open results, the maintainer status and the data of each player wallet (its seqno, its TON balance and its DGS balance) from the console messages (`architecture.md`, *Console object*). It opens the console channel when the console opens, and keeps it open on each page. It reads the address of GameLobby and the address of the jetton master only from the console messages. The console build holds no value for these two addresses.
- The testnet mode version reports on each channel whether the page is active or idle, with the rules of `architecture.md`, *Idle connections*. The page is idle while its tab is hidden, or while its visible tab got no input for 5 minutes. An input is a pointer move, a pointer down, a wheel scroll, a touch start or a key down. The page becomes active when its tab becomes visible, with no input, and a visible idle page becomes active at its next input. The version sends the current state at once after each open of a channel, and again on each channel at each change. On the console channel, the activity report follows the hello. The idle time of 5 minutes is one named constant in the web code. A test can set a shorter value. No URL parameter sets it. Simulated mode has no backend, so it sends no activity report.
- The local demo uses the testnet mode version with no change. The console build gets the URL of the local backend. The sandbox chain is a different chain from TON testnet, but the chain connection sees no difference.
- The testnet mode version signs each message of a player wallet with the seqno of that wallet from the last console message, and with an expiry time 60 s after the signing. After a send, until the expiry time of the sent message passes, it uses the larger of that seqno and the seqno of the sent message plus 1.
- The testnet mode version gives each request to the relay a time limit of 10 s. When the relay gives no answer within the limit, the chain connection ends the request and returns `R2 BackendUnreachable`. So a relay with no answer holds the send slot for at most 10 s, and the next send of each player can go. The 10 s is a design value of the console.
- The testnet mode version keeps the round id of each Shoot and each Pass of the on-turn card that waits for its result (*Reactions*, kind 3 of **Console refusals**).
- Each version computes the minimum TON of each message with the method of `contracts/table.md`, *Gas and fees*. It uses the gas constants of `contracts/contracts/fees.tolk`, which `packages/contracts-ts` copies, and the fee prices of the chain. The simulated mode version reads the fee prices from the config of the simulated chain. The testnet mode version reads them from the console messages.

### Contract code

Serves intent 2.

The console in simulated mode runs the same contract code that the Acton tests pass:

1. The console loads the code of each contract only from the output of the Acton build in `contracts/build`. The console compiles no contract.
2. For each contract that the console loads, CI compares its code hash with the code hash in the output of the Acton build.
3. A bun test loads the same code and plays a full game on `@ton/sandbox`.

When a difference in behavior between `@ton/sandbox` and the Acton emulator affects a step of that game, the bun test fails.

### Chain time

Serves intents 2, 3 and 4, and principle 9.

In simulated mode, the chain time follows real time. So a turn expires in simulated mode in the same way as on testnet.

1. The chain connection of simulated mode keeps a time offset. At the start, the time offset is 0.
2. With a block interval of 0, the chain connection runs a tick about every second. With a block interval above 0, each block runs a tick at its start (see *Blocks*). A tick sets the chain time to the browser clock plus the time offset.
3. A tick never moves the chain time back. When the browser clock plus the time offset is before the current chain time, the tick keeps the current chain time.
4. The chain connection runs one job at a time: a send, a tick, a move of the chain time control or a block. A job never runs during a different job. With a block interval above 0, a send only puts its external message on the list of the next block. The transactions of its trace run in the later blocks.
5. After each tick, the simulated maintainer reads the upkeep state (see *Simulated maintainer*).

When the player on turn does not act, the chain time reaches the turn deadline in real time. Then the simulated maintainer sends the Timeout, as the backend does on testnet.

The browser can delay a tick, for example in a hidden tab. The next tick sets the chain time from the browser clock again. So the chain time is equal to real time again after that tick.

The chain time control (see *Test controls*) works as follows:

1. The tester chooses an amount of time.
2. The control adds that amount to the time offset.
3. The control runs a tick at once. So the chain time moves forward by that amount. With a block interval above 0, the page shows the new chain time at the next block (*Blocks*, **Snapshot**).
4. Each later tick uses the new time offset. So the chain time never moves back after a move.

The control only moves the chain time. It sends no message and no Timeout.

The chain connection reads the browser clock through one clock function. It runs the ticks and the blocks through one timer. A test replaces both with a fake clock and a fake timer. So a test of the chain time does not depend on the wall clock (principle 5).

### Blocks

Serves intents 2 and 12, and principles 5 and 9.

In simulated mode, the simulated chain makes blocks at the speed of TON mainnet. So the pending state of each action shows for about as long as on mainnet. The design reasons:

- TON mainnet makes a block about every 400 ms since Catchain 2.0. A transaction is final about 0.4 to 1 s after its block (docs.ton.org, *Sub-second finality*).
- TON documents no time for one message hop. The console uses one hop for each block as its model.
- With this model, a Pass takes about 1.2 s and a Deposit about 2 s. The exact time depends on the number of hops of the trace.

**Block interval.**

1. The URL parameter `?blockMs=<n>` sets the block interval in milliseconds. `<n>` is a whole number from 0 to 10000.
2. With no `?blockMs=`, the page uses a block interval of 400 ms.
3. A value that is not a whole number from 0 to 10000 stops the start. The page shows the start failure view (*Page layout*, **Start view**) with the error name `BlockIntervalInvalid`.
4. A test that creates the chain connection directly gets a block interval of 0, unless the test sets a different value.
5. Each automated browser test loads the page with `?blockMs=0`, unless the test sets a different value.
6. In testnet mode, the console ignores `?blockMs=`. The chain makes its own blocks.

The deploy and the start funding (*Chain connection*) run at once, with no blocks, before the page shows the chain. The blocks start after that.

**Blocks with an interval above 0.**

1. The chain connection runs a block at each block interval, through the one timer of *Chain time*.
2. A block first runs a tick. So each transaction of the block has the chain time of that block as its block time.
3. Then the block runs each message on the list of that block, in the order in which the messages entered the list.
4. A send puts its external message on the list of the next block, and runs no transaction itself. This applies to each send: of a control of the page, of the test handle, of a faucet and of the simulated maintainer.
5. Each internal message and each bounce that a transaction creates goes on the list of the next block. So each message hop of a trace takes one block.
6. After the messages of the block, the simulated maintainer reads the upkeep state (*Simulated maintainer*).
7. The trace of a send ends in the block in which its transactions create no new message. The next block is the finality block of that trace.
8. At its finality block, the action of the trace gets its result: the chain result or a refusal (*Reactions*).

The browser can delay a block, for example in a hidden tab. The late block runs each message on its list at the chain time of that block. A delay changes no order of the messages.

A Shoot or a Pass reaches the table one block or more after the press. When the block time of that transaction is at or after the turn deadline, the table refuses it with `1302 TurnExpired`, as on testnet.

**Snapshot.** With a block interval above 0, the page sees the chain one block late. At the start of each block, before its tick, the chain connection publishes the snapshot that it read at the end of the previous block. So the result of an action and the state change of that action show at the same time, at the finality block. While a trace runs, the snapshot can show the state after some of its hops. For example, the wallet balance of a Deposit goes down before the player balance goes up. The pending state of the action shows during that time.

**Effects on the page.** With a block interval above 0:

- Each pending action shows its spinner and "sending" until the finality block of its trace (*Reactions*, **Pending actions**). The Move DGS popover shows its confirming state until that block.
- A console refusal sends no message, so its reaction shows at once.
- The Timeout overlay shows the state Waiting from the turn deadline until the finality block of the Timeout. Then it shows "Timed out" (*On-turn card*, **Timeout overlay**).
- A Timeout can move the turn while a card action waits for its result. The card then follows *Reactions*, **Card actions and a new screen**.

**Block interval 0.** The chain connection makes no blocks. A send runs each transaction of its trace at once, in the send. The action gets its result in the send, and the chain connection publishes the snapshot after the send. The ticks follow *Chain time*.

### Page layout

Serves intents 1, 5, 6, 10, 11, 12, 13 and 15.

The console has one lobby page and one page for each table.

The lobby page shows these areas:

1. **Tables:** a list of the tables. Each entry opens the page of that table. In simulated mode, the first entry is the test table, with the label "Test table". The lobby tables follow it. In testnet mode, the list holds only the lobby tables. In testnet mode, the State column of an entry shows "reading…" until the console read a state message of that table, also while each read fails with `R4 TableReadFailed`. It shows "not ready" only for a table of version 0.0.0 (*Table not ready*).

   In testnet mode, the heading of the list shows "reading the chain…" with a spinner until the first lobby table list. With an empty list, the area shows "No table on the chain. Open one with the form below."
2. **Open a table:** a form that sends `OpenTable` to GameLobby (see `contracts/lobby.md`). When the lobby refuses the open, the form shows the `TableOpenRefused` code. See *Open a table form*.
3. **Open log:** a list of each `OpenTable` request that the console sent, with its result.
4. **Player wallets:** one row for each player wallet, with its TON balance and its DGS balance. In simulated mode, each row also has the faucet buttons (see *Test controls*).

   In testnet mode, a balance that the console did not read yet shows "—" in Geist Mono, with the hint "Reading the wallet…". This rule applies to each place that shows a TON balance or a wallet balance: the player wallet rows, the TON value and the wallet balance of the balance readout of a player row, the balance line of the Move DGS popover, the opener select of the Open a table form and the Wallet readout of the on-turn card. A dash is not a number, so the rule "each number shows one state" holds (*Visual style*).
5. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the maintainer status (see *Maintainer status* and *Status bar*).

The lobby checks each open (principle 1). The console decides no result.

The page of a table shows these areas:

1. **Round area:** the current round, the pot, the seat ring and the round history. See *Round area*.
2. **On-turn card:** the readouts and the actions of the player on turn. See *On-turn card*.
3. **Seated players:** one row for each seated player, in the seat order. This includes a seated player whose key is not in this browser (see **Unknown player** below).
4. **Bench players:** one row for each bench player.
5. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the two Timeout values (the current turn and the last Timeout) and the maintainer status. See *Timeout status*, *Maintainer status* and *Status bar*.

Each player row has these parts, in this order:

- The player identity: the player name and the address of the player wallet.
- The status tags: the skip mark and the turn label. The skip mark shows on the row of a seated player with a pending skip (see **Skip mark** below). The turn label shows only on the row of the player of the shown turn (see **Turn label** below). The pending mark shows on the row of each player whose seat, player balance, turn label or skip mark comes from the predicted copy and differs from the confirmed copy (see *Predictions*).
- The balance readout: plain text in one cell, in the form "TON <n> · Wallet <n> DGS → Table <n> DGS". An example is "TON 9.84 · Wallet 120 DGS → Table 40 DGS". The first `<n>` is the TON balance of the player wallet, with 2 decimals, rounded down. The second `<n>` is the wallet balance. The third `<n>` is the player balance in the table. The readout is not a button. The TON value lets the tester monitor the TON that the wallet has for the fees of its actions. It has no state and no color of its own. As each other TON balance, it follows the first-load rule (area 4 of the lobby page) and the muted color (*Status bar*, **Old values**). In simulated mode, the tester adds TON with the faucet "+10 TON" of the lobby page (*Test controls*).
- The Move DGS buttons: one button group with the two buttons "Deposit" and "Withdraw". Each one opens the same Move DGS popover, which sends the actions Deposit and Withdraw. The pressed button sets the direction of the popover at the open (see *Move DGS popover*). Deposit is a jetton transfer from the wallet to the table (see `contracts/jetton.md`). Withdraw moves DGS from the player balance back to the wallet. While the popover is open, the button that opened it shows its open state in the neutral grey style, never with the orange border. The open state is neither the primary action nor the selected state, so it uses no orange (*Visual style*).
- The seat button (see **Seat button** below).
- The result area: the reaction to the last action of the row (see *Reactions*). For example, a Join from a player whose player balance is less than one blind shows `1203 JoinBelowBlind` with its why line and its fix line, and the seated players stay unchanged.

A player row has no Shoot and no Pass. Shoot and Pass are only on the on-turn card (*On-turn card*).

The table checks each action, also Deposit and Withdraw (principle 1). The console decides no result.

**Seat button.** Each player row has one seat button in place of the two buttons Join and Leave:

- For a player with no seat, the button shows Join and sends a Join.
- For a seated player, the button shows Leave and sends a Leave.
- The console reads the seat from the seats of the shown copy in the last snapshot. While the action of the button is pending, the button keeps its label and shows its spinner (*Reactions*, **Pending actions**). After the result, the label follows the seats again.
- The button has the same place and a fixed width of 80 px in each row and in each state, also with the spinner. So the row does not shift when the label changes.

**Unknown player.** In testnet mode, a seated player can have a key that is not in this browser, for example a key of a different browser. The console has no player name for that player.

- Each place that names a player shows that player as the short address of *Status bar*, rule 3, with the full address in the hint. These places are the player rows, the seat ring, the header of the on-turn card, the Next step line and the round history.
- The row of that player shows the short address, the player balance, the skip mark and the turn label. It shows no TON value and no wallet balance. It has no Move DGS buttons and no seat button, because the console cannot sign for that wallet.
- The on-turn card, the seat ring and the row read the player balance of that player from the state of the table, as for each other player.
- When that player is on turn, the on-turn card disables Shoot and Pass. Each one has a hint (*Disabled controls*). The bet controls and the High or Low choice stay as the turn screen sets them.

**Skip mark.** The console reads the pending skips from the events of the table:

1. A `TurnSkipped` event of a player sets the skip mark on the row of that player.
2. A `RoundStarted` event of that player removes the mark. The table started the turn, so it removed the pending skip.
3. A `SeatRemoved` event of that player removes the mark with the row.

While the state message holds a prediction, the skip marks follow the pending skips of the seats of the predicted copy.

The mark has the mark ⚠ (*Visual style*). Its text tells the tester that the table skipped the turn of the player. It also tells the tester that the player must deposit to one blind or more before the next turn of that player. Else the table removes the seat at that turn. The hint of the mark shows the amount that the player needs: one blind less the player balance.

**Turn label.** The row of the player of the shown turn shows the label "on turn · <s> s left", with the turn countdown. For a predicted turn, the label is "on turn · ≈ <s> s left", with the estimated countdown (*Predictions*). The console reads the turn and the turn deadline from the shown copy, not from the screen that the on-turn card shows. So the label shows also while a waiting screen of a different player waits for a click (intent 11).

- At and after the turn deadline, the label shows "on turn · ⚠ turn expired".
- No other row shows a turn label. When no turn waits, no row shows it.
- The label is text. So the row on turn is not marked by color alone.
- In testnet mode, the countdown uses the current time that the chain connection gives, as the deadline lock does (*On-turn card*).

**Start view.** The page shows the start view before the console script runs (intent 12). The start view is in `index.html`, inside the root element of the app. It shows the header text of the page, the mode of the console and one line with a spinner. The line is "Starting the simulated chain…" in simulated mode and "Connecting to the backend…" in testnet mode. The first render of the app replaces it.

The start view finds the mode in the same order as the console: the URL parameter `mode`, then the mode of the build (`VITE_STDG_MODE`), then simulated mode. The build writes its mode into `index.html`. A small inline script in `index.html` reads the URL parameter and sets the mode and the line. It runs before the console script, so the start view shows the mode also when the console script does not load.

When the simulated chain does not start, the page shows the same frame with the line "⚠ The simulated chain did not start. <name>: <message>.", with the name and the message of the error, and one button "Reload".

**Table page before its first state.** In testnet mode, a table page shows "Reading table <address>…" with a spinner until the first state message of the table. `<address>` is the short address (*Status bar*, rule 3). The page shows that the chain has no table at the address only after the first lobby table list holds no such table. A table page never shows "not ready" for a table that it did not read. "not ready" means only a table of version 0.0.0 (*Table not ready*).

### Move DGS popover

Serves intents 1, 8 and 12.

The two Move DGS buttons of a player row open one small popover below the button group. The button "Deposit" opens it in Deposit, and the button "Withdraw" opens it in Withdraw. Each open with no preset clears the amount field. The popover has these parts:

1. **Direction toggle:** two options, "Deposit" (wallet → table) and "Withdraw" (table → wallet). The tester can change the direction with the toggle and keep the popover open. The toggle has the same segmented style as the High or Low choice of the on-turn card: one row of flush cells, with the same selected style. Both are radio groups, so a screen reader reads each option as a radio. The console has one segmented style.
2. **Balance line:** "In wallet: <n> DGS" in Deposit, with the wallet balance. "In table: <n> DGS" in Withdraw, with the player balance. A balance that the console did not read yet shows "—" (*Page layout*, area 4).
3. **Amount field:** a DGS amount as text (*Reactions*, **Console refusals**, kind 1).
4. **Quick amounts:** three buttons that fill the amount field. They send nothing.
   - **Max:** the exact amount of the balance line, with all its decimals. While the balance line shows "—", Max is disabled (*Disabled controls*).
   - **1 blind (<n>):** the blind of the table. `<n>` is that amount, for example "1 blind (2.00)".
   - **5 blinds (<n>):** 5 times the blind of the table. `<n>` is that amount, for example "5 blinds (10.00)".
5. **Submit button:** its text follows the direction and the amount field, in the form "<direction> <amount> DGS". Examples are "Deposit 10 DGS" and "Withdraw 10 DGS". The field can hold no number (*Reactions*, **Console refusals**, kind 1, check 3). Then the text is "Deposit" or "Withdraw" with no amount. The button stays enabled, so each console refusal of the amount text stays reachable.
6. **Confirming state:** from the press to the result, the submit button shows a spinner and the text "Confirming…" (*Reactions*, **Pending actions**). The direction toggle, the amount field and the quick amounts are disabled until the result too (*Disabled controls*).
7. **Result:** the reaction of the action, below the amount field (*Reactions*). When the table accepts the action, the reaction shows "ok · Table <before> → <after> DGS". `<before>` is the player balance at the press. `<after>` is the player balance after the result.

The popover never blocks an amount above the balance line. A quick amount can also fill such an amount. The contracts check each amount (*Visual style*). So each refusal of a Deposit or a Withdraw by a contract stays reachable (*Misuse cases*, cases 20 to 28).

**Withdraw of a seated player.** For a seated player, the button "Withdraw" of the row stays enabled, and it opens the popover in Withdraw. In the popover, the Withdraw option of the direction toggle and the submit button in Withdraw show muted text and a dashed outline. When it is selected, the Withdraw option keeps the normal selected fill. Each one has the hint "A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw." The hint shows when the pointer is on the control or when the control has the keyboard focus. These two controls are not disabled. A press of the option selects Withdraw. A press of the submit button sends the Withdraw, and the table refuses it with `1500 SeatedWithdraw` (misuse case 23). So the tester sees that the table checks the Withdraw (principle 1).

**Fix button of `1203 JoinBelowBlind`.** In the result area of a player row, the reaction of `1203 JoinBelowBlind` has the button "Deposit <short> DGS" after its fix line. `<short>` is the value slot of the fix line. A press opens the Move DGS popover of that row in Deposit, with `<short>` in the amount field. The press sends nothing.

### Status bar

Serves intents 1, 6, 9 and 12, and `architecture.md` intent 13.

In the local demo, the status bar names the chain "local sandbox". So the tester can see that the console does not run on TON testnet.

The status bar of the lobby page and of each table page is one line high: each item of the bar is in the same row. These rules keep it one line high:

1. At a page width of 1280 px or more, the bar never wraps, also with the longest values that it can show.
2. The bar has room for each value up to these bounds:
   - A round id of 4 digits, in the last-Timeout value.
   - A Timeout count of 3 digits, in the maintainer status.
   - A TON balance of 4 digits and 3 decimals, in the maintainer status.
   - The longest state of the maintainer, "Timeout failing", with an exit code of 5 digits.
   - The time of "Timeout due at <time>", in a fixed format with hours, minutes and seconds.
3. The bar shows the address of the maintainer wallet shortened. Its hint shows the full address.
4. A value above its bound shortens to fit, and its hint shows the full value. The bar stays one line high.
5. The table channel item and the console channel item follow rule 4. When the bar has no room, a channel item shortens from its end to fit, and its hint shows the full text. So its first words ("⚠ table offline", "⚠ backend offline", "table paused", "backend paused") stay in view.

**Table channel item.** In testnet mode, the status bar of a table page shows the state of the table channel after the current-turn value:

- "table live" while the table channel is open and the page is active. Also, the last state message came after the last open of the channel and after the last change of the page to active.
- "table paused (tab idle) · last update <time>" while the table channel is open and the page is idle (`architecture.md`, *Idle connections*). The item stays after the page becomes active again, until the first state message after that change. `<time>` is the time of the last state message, with hours, minutes and seconds.
- "table paused (tab idle) · no update yet" in the same case, before the first state message of the channel.
- "⚠ table offline · last update <time>" from the close of the table channel until the next state message. `<time>` is the time of the last state message, with hours, minutes and seconds.
- "⚠ table offline · no update yet" when the table channel closes before its first state message.

While the table channel is closed, the offline text shows, also when the page is idle.

In simulated mode, the status bar shows no table channel item.

**Console channel item.** In testnet mode, the status bar of the lobby page and of each table page shows the state of the console channel, before the table channel item:

- "backend live" while the console channel is open and the page is active. Also, the last console message came after the last open of the channel and after the last change of the page to active.
- "backend paused (tab idle) · last update <time>" while the console channel is open and the page is idle (`architecture.md`, *Idle connections*). The item stays after the page becomes active again, until the first console message after that change. `<time>` is the time of the last console message, with hours, minutes and seconds.
- "backend paused (tab idle) · no update yet" in the same case, before the first console message of the channel.
- "⚠ backend offline · last update <time>" from the close of the console channel until the next console message. `<time>` is the time of the last console message, with hours, minutes and seconds.
- "⚠ backend offline · no update yet" when the console channel closes before its first console message.

While the console channel is closed, the offline text shows, also when the page is idle.

Rule 0 of the Next step line uses the same `<time>`. With no state message yet, rule 0 says "⚠ The table connection dropped before the first update." in place of its first sentence.

The maintainer state "lost contact" stays as *Maintainer status* sets it. In simulated mode, the status bar shows no console channel item.

**Old values.** In testnet mode, while a channel is offline or its item shows paused, each value that the console reads from the messages of that channel shows in the muted color:

- Table channel: the readouts of the on-turn card, the pot, the player balances of the rows and of the seat ring, the Timeout values of the status bar, the state Timeout failing, the overlay states Waiting and Stuck, the estimated countdown and each pending mark.
- Console channel: the lobby table list, the TON balances and the wallet balances, and the maintainer status other than the state.

Each such value keeps its last value. The muted color tells the tester that the value can be old. A paused channel still gets a message after each read of an idle table (`architecture.md`, *Chain reads*). The value then changes, and it keeps the muted color until the paused item goes. The Next step line and the turn countdowns show no offline text for a paused channel.

The bar stays at the bottom of the page, so it covers the part of the page below it. The page keeps each control reachable:

1. The page keeps an empty space at its end. The space is at least as high as the bar.
2. The page sets a scroll padding at its bottom, equal to the height of the bar.
3. So each control of the page can scroll to a place above the bar, and a scroll of a control into view stops above the bar.

### Round area

Serves intents 1, 7, 10, 11, 12 and 13.

The round area of a table page has these parts:

1. **Next step line:** a line at the top of the area. It tells the tester the next action, from the state of the table. The line is outside the on-turn card. So it can name the player of the live turn while the card shows a different player (intent 10). The line uses the first rule that applies:
   0. Testnet mode, and the table channel is offline: "⚠ The table connection dropped at <time>. The console connects again. The turn, the time left, the balances and the Timeout state can be old." While a waiting screen shows, the line then adds the text of rule 1 after this text, with "≤ <s> s left" in place of "<s> s left".
   1. A waiting screen shows, and a shown turn waits. The line names the live turn first, then the click:
      - The turn deadline is in the future, and no other waiting screen follows the shown screen: "<player>'s turn runs · <s> s left. Click "<label>" to go to it."
      - The turn deadline is in the future, and `<K>` other waiting screens follow the shown screen: "<player>'s turn runs · <s> s left. <K> more screens wait before it: click "<label>", or click "Skip to now" to go to the turn now." With "screen waits" in place of "screens wait" when `<K>` is 1.
      - The turn is expired: "⚠ <player>'s turn is expired.", then the Timeout sentence of rule 2, then "Click "<label>" on the on-turn card."

      `<player>` is the player of the shown turn. `<label>` is the label of the button of the shown screen. `<K>` is the `<K>` of the lag line.
   2. The turn screen shows, and the turn is expired. The line shows the Timeout sentence:
      - Simulated mode, maintainer state too low: "The maintainer TON is too low. Press "Faucet +10 TON" in the status bar."
      - Testnet mode, maintainer state too low: "The maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet."
      - Testnet mode, maintainer state Timeout failing: "The Timeouts of this round fail with exit code <code>. Report it as a defect, with the code."
      - Else: "Wait for the Timeout. The maintainer sends it."
   3. A waiting screen shows, and no turn waits: "Click "<label>" on the on-turn card."
   4. The seated players are fewer than the min players: join more players.
   5. A turn waits: Shoot or Pass for the player on turn. For a predicted turn: "Wait for the chain to start the turn of <player>."
   6. Else: wait for the next round.

   For a predicted turn, each "<s> s left" of the line is "≈ <s> s left", with the estimated countdown. A predicted turn has no turn deadline, so it is never expired, and rule 2 never applies to it (*Predictions*).
2. **Cards:** the two gate cards and the slot of the hit card of the current round.
3. **Pot:** to the right of the cards, the pot shows these values:
   - The pot number. The first pot of the table has the number 1. Each `PotEnded` event adds 1.
   - The pot size.
   - The last change of the pot, from the last `PotChanged` event.
   - The blind of the table.
   - The number of paid players and the number of seated players.
4. **Seat ring:** to the right of the pot, in a column with a fixed width:
   - The seat ring is a ring in the shape of a pill.
   - The ring shows only the seated players, in the seat order. It shows no empty seat and no join slot.
   - The first player in the seat order is at the top of the ring. The other seated players follow clockwise, in the seat order, at equal spacing.
   - Each seat keeps its place on the ring from turn to turn. The ring never rotates to put the player on turn at the top. Only a change of the seated players (a Join, a Leave or a seat removal) changes the places and the spacing.
   - The ring marks the player of the shown turn in its place: the avatar of that player has an outline ring, and the name of that player has the foreground color. The names of the other players have the muted color.
   - The caption below the seat count is "seated · min <minPlayers>". It has no mark of a turn order. The ring has the accessible name "Seats in seat order".
   - When the pointer is on a player of the ring, the ring shows these values of the player:
     - The player name and the place in the seat order.
     - The player balance and the wallet balance.
     - The pot blind, paid or due.
     - The Timeout count.
5. **Round history:** below the other parts, in an area that scrolls. It shows one entry for each ended round, each skip, each seat removal and each rollback. The newest entry is first, by the `lt` of its events. A rolled-back entry has no event. It goes above each entry that the console had when the console read the rollback:
   - **Round:** the console reads the entry from the events `RoundStarted` and `RoundEnded`. The entry shows the round id, the player name, the cards, the choice, the bet, the outcome and the money change.
   - **Skip:** the console reads the entry from a `TurnSkipped` event. The entry shows the player name and tells the tester that the table skipped the turn, because the player balance was less than one blind. A skip has no round id, no cards and no money change (`gameplay/table-flow.md`, *Turn start*).
   - **Seat removal:** the console reads the entry from a `SeatRemoved` event with the reason ShortTurn or Timeout. The entry shows the player name and the reason. A Leave gets no entry of this kind, because the tester sent it.
   - **Rolled-back entry:** the console reads the entry from a rollback (*Predictions*). The entry shows the player name, the round id, the kind of the predicted message, the chip "⚠ rolled back" and the reason text of the rollback. It shows no cards and no money change. Its text has the muted color. The chip has a dashed outline. So the entry looks different from an entry of a chain event.

   A player with no player name shows as a short address in the form of the status bar (*Status bar*, rule 3). An example is a player whose key is not in this browser. Its hint shows the full address. So the Outcome column stays in view at a page width of 1280 px.

**Next step line style.** While rule 1 applies, the line has the foreground color, not the muted color. The seconds use Geist Mono. At 10 s or less, the line starts with the mark ⚠. The line uses no orange (*Visual style*).

Example of rule 1:

```
Bob's turn runs · 24 s left. Click "No move, next round" to go to it.
```

**Turn countdown.** Three places show the turn countdown: the Next step line (rule 1), the turn label of the row (*Page layout*) and the time readout of the turn screen (*On-turn card*). Each place reads the chain time and the turn deadline of one state of the table, in one render, and shows the form "<s> s left". So the three places never show different values. In testnet mode, while the table channel is offline, each place shows "≤ <s> s left" in the muted color. The turn deadline is a fixed time, so the value is an upper limit. The turn itself can be over. For a predicted turn, each place shows the estimated countdown "≈ <s> s left" of one estimated deadline, in one render (*Predictions*). While the table channel is offline, it has the muted color.

**Screen reader.** The line is a polite live region (`aria-live="polite"`). A screen reader reads the line when its rule changes, not at each second. The seconds of each turn countdown are in an element with `role="timer"`, which a screen reader does not read at each change.

The round area shows the time to the turn deadline only in rule 1 of the Next step line. The turn screen, the turn label of the row and the status bar also show it.

### On-turn card

Serves intents 1, 7, 10, 11 and 14, `gameplay/round.md` intents 3, 4 and 6, and `gameplay/table-flow.md` intent 6.

The on-turn card follows the player on turn. After a Shoot or a Pass, the card shows the next player on turn by itself. After a round with adjacent gates, after a Timeout and after a seat removal at a turn start, the card waits for a click of the tester. See **Adjacent gates**, **Timeout overlay** and **Removal screen** below. When more screens wait, the lag line lets the tester skip them (see **Lag line** below).

**One player on the card.** Each screen shows only its screen player (intent 10). A waiting screen shows no readout, no countdown, no Timeout state, no name and no message of the player of the live turn. The Next step line, the turn label of the row and the status bar tell the tester the state of the live turn while a waiting screen shows.

**Waiting-screen frame.** Each waiting screen marks itself as past:

- The header has the form "<name> · round <id> · <outcome>". `<outcome>` is a chip: "no move" for the adjacent-gates card, "timeout" for the "Timed out" overlay, "seat removed" for the removal screen. The chip uses the words of the Outcome column of the round history. A removal screen with no round has the header "<name> · seat removed". The header has no word "turn".
- The avatar of the screen player has an outline, not the fill of the turn screen.
- The card has a dashed border.

**Turn time and waiting screens.** The live turn starts in the same message as the waiting screen. A waiting screen leaves the live player time to act only when the turn time is more than the lag of the page plus about 5 s (intent 11). At a shorter turn time, the tester clicks the button of the waiting screen at once, or "Skip to now" when the lag line shows. The player row has no Shoot and no Pass (*Page layout*).

The table charges the pot blind when the first turn of a player in a pot starts (`gameplay/table-flow.md` intent 2). So the readouts already show the values after the pot blind of the current turn.

**Readouts.** The card shows these values of the player on turn:

- **Balance:** the player balance, from the state of the table (also for an unknown player, *Page layout*).
- **Pot:** the pot size.
- **Wallet:** the wallet balance.
- The time to the turn deadline. Only the turn screen shows it. In testnet mode, its hint is "A message reaches the chain some seconds after the press. A Shoot or a Pass close to the turn deadline can get 1302 TurnExpired."

**Bet amount.** The card holds these bet controls:

- A quick strip with 5 steps:
  - **Min:** one blind.
  - **25%**, **50%** and **75%:** that part of the pot, rounded down to the smallest unit of DGS.
  - **Max:** the max bet.
- The buttons − and +. Each press changes the bet amount by one blind. The buttons do not stop at the max bet.
- A slider from Min to Max.

A quick step whose amount is above the max bet is disabled (see *Disabled controls*). A quick step whose amount is less than one blind stays enabled, because the table checks each bet.

The max bet comes from the bet limits of `gameplay/round.md` (*Bet limits*, checks 4 to 6):

- When the gate ranks differ, the max bet is the smaller of the pot and half the player balance.
- When the gate ranks are equal, the max bet is the smaller of the pot and one third of the player balance.

Each value is rounded down to the smallest unit of DGS.

**High or Low.** When the gate ranks are equal, the card shows the choice High or Low. The choice always has a value, so Shoot never waits for a choice. At the start of the turn, the console selects one side:

1. The console counts the cards in the shoe copy above the gate rank and below the gate rank.
2. It selects High when more cards are above. It selects Low when more cards are below.
3. When the two counts are equal, it selects High.

The tester can change the choice before Shoot.

**Outcome tiles.** The card shows one tile for each outcome of the hit card. Each tile shows the money change for the current bet amount and the chance of the outcome:

- When the gate ranks differ, the card shows 3 tiles:
  - A rank between the gates: win 1× the bet.
  - A rank outside the gates: lose 1× the bet.
  - A rank on a post: lose 2× the bet.
- When the gate ranks are equal, the card shows 3 tiles:
  - A rank above the gates.
  - A rank below the gates.
  - The same rank: lose 3× the bet.

  The money change of the first two tiles follows the High or Low choice: win or lose 1× the bet.

The chance of a tile is a fraction of the shoe copy: the cards that give the outcome, divided by all cards. The tiles do not read the queue copy.

**Pass and Shoot.** The card holds the buttons Pass and Shoot, in a width ratio of 2:3. Shoot is on the right. Shoot sends the bet amount and, with equal gate ranks, the choice.

**Deadline lock.** When the chain time is 2 s or less before the turn deadline, the bet controls and the High or Low choice are disabled. Pass and Shoot stay enabled, because the table checks the turn deadline (*Visual style*). Each disabled control has its hint (see *Disabled controls*). In testnet mode, the card uses the current time that the chain connection gives.

**Adjacent gates.** When the gate ranks are adjacent, the round has no move (`gameplay/round.md` intent 1). The card then shows only the gate cards and one button, "No move, next round". It shows no bet controls, no Pass and no Shoot.

- The card stays until the tester clicks the button. Then the card shows the next screen.
- The button sends no message. The table already moved the turn in the same message that drew the gate cards.
- While the card waits, the live turn runs on the chain. The card shows nothing of the live turn. The Next step line shows the player of the live turn and the time to its turn deadline (*Round area*, rule 1). The row of that player shows its turn label (*Page layout*). The status bar shows its turn deadline.
- When the live turn expires while the card waits, the card still shows only the adjacent-gates screen. No Timeout overlay covers it, and its button stays enabled.
- The console does not pause the chain time while the card waits, also in simulated mode.

**Timeout overlay.** When the turn of the turn screen is expired, a dim overlay covers the card. A waiting screen never gets the overlay of a different turn (intent 10). The tester must see what happened before the card moves on. The overlay has these states:

1. **Waiting:** the simulated maintainer or the backend did not send the Timeout yet, or sent it and the table did not confirm it yet. Also, the state message holds no prediction of that Timeout. The overlay tells the tester that the turn is expired and that the console waits for the Timeout. It shows no button.
2. **Stuck:** the maintainer sends no Timeout. The overlay shows no button. Its text tells the tester the reason:
   - Maintainer state too low, simulated mode: the maintainer TON is too low. Press "Faucet +10 TON" in the status bar (see *Simulated maintainer*).
   - Maintainer state too low, testnet mode: the maintainer TON is too low, so no Timeout comes. The backend operator must fund the maintainer wallet.
   - Maintainer state Timeout failing, testnet mode: the Timeouts of this round fail with the exit code of the status bar. Report it as a defect, with the code.
3. **Timed out:** the table confirmed the Timeout, or the prediction holds the Timeout (testnet mode). The overlay shows these lines and one button, "Timed out, next round":
   - The text "<name> has timed out", with the player name in place of `<name>`.
   - At the second Timeout in a row for the player, a line that tells the tester that the player leaves the seat. For a predicted Timeout, the line shows when the predicted copy has no seat of the player.
   - For a predicted Timeout, the pending mark (*Predictions*, **Predicted Timeout**).

In the states Waiting and Stuck, Pass and Shoot stay reachable above the overlay (misuse case 15). In the state Timed out, the overlay covers Pass and Shoot too.

The card moves to the next screen only when the tester clicks "Timed out, next round". The button sends no message. The table already moved the turn in the Timeout message. The console does not pause the chain time while the card waits.

While the "Timed out" overlay waits for a click, the overlay shows nothing of the live turn: no name, no countdown and no Timeout state. The Next step line shows them (*Round area*, rule 1).

**Removal screen.** A turn start removes the seat of a player when the player balance is less than one blind at the second turn in a row (`gameplay/table-flow.md` intent 6). Then the card shows the removal screen. The console reads it from a `SeatRemoved` event with the reason ShortTurn. The screen shows these lines and one button, "Seat removed, next round":

- The text "<name> lost the seat", with the player name in place of `<name>`.
- A line that tells the tester the reason. The player balance was less than one blind at two turns in a row of that player.

The card moves to the next screen only when the tester clicks "Seat removed, next round". The button sends no message. The table already removed the seat and moved the turn in the same message. The console does not pause the chain time while the card waits.

While the removal screen waits for a click, the card shows nothing of the live turn. No Timeout overlay covers the removal screen. The Next step line shows the state of the live turn (*Round area*, rule 1).

A seat removal after the second Timeout in a row gets no removal screen. The Timeout overlay already tells the tester that the player leaves the seat. A Leave gets no removal screen, because the tester sent it.

**Lag line.** The card shows its screens in the `lt` order of their events. Each waiting screen waits for a click, and the chain time does not pause. So the chain can move several rounds ahead of the card, and a turn can start and time out before the card shows it.

- When at least one waiting screen waits after the shown screen, the card shows the lag line at its top.
- The lag line shows the text "Chain is at round <N>, <K> screens left", with "screen" in place of "screens" when `<K>` is 1. `<N>` is the round id of the current round on the chain. `<K>` is the number of waiting screens after the shown screen.
- The lag line has the button "Skip to now". A click drops the shown screen and each waiting screen at once. The card then shows the current state on the chain: the turn of the player on turn now, or no turn. When that turn is expired, the card shows the Timeout overlay of that turn.
- The click sends no message. The console does not pause the chain time, also while the lag line shows.

### Predictions

Serves intents 7, 12, 13, 14 and 15, and `architecture.md` intents 1, 4 and 12.

In testnet mode, the backend predicts the result of a Timeout, a Pass and a Leave before the chain confirms it (`architecture.md`, *Predictions*). The console shows the prediction at once, so that the tester does not wait for the chain. The contract stays the only authority (principle 1). The confirmed copy always replaces a prediction.

**Source.**

- The console reads the prediction only from the prediction field of the state message, and the rollbacks only from its removed predictions (*Chain connection*).
- The console computes no prediction of its own. It never reads the queue copy, the shoe copy or the next cards control for a prediction. So each browser of a table shows the same prediction (`architecture.md` intent 1).
- Simulated mode has no prediction. In simulated mode, the page shows no pending mark, no predicted turn, no rollback line and no rolled-back entry (`architecture.md` intent 12).
- A state message holds only the last 10 removed predictions. So the console keeps each removed prediction that it got, by its hash, its kind and its round id, as it keeps the recent events.
- A Join and a Shoot have no prediction (`architecture.md` intents 7 and 8). The console shows a Join and a Shoot only from the confirmed copy. Their buttons keep the pending state of *Reactions* until the result.

**Shown copy.** The page shows these values from the shown copy:

- The seats: the seated players and the bench players, the seat ring and the seat button of each row.
- The player balances: the balance readout of each row, the seat ring and the Balance readout of the on-turn card.
- The pot size.
- The player of the shown turn: the turn label, the mark of the seat ring, the turn screen of the on-turn card and the Next step line.
- The timeout counts and the skip marks.

The page shows some values only from the confirmed copy. These are the gate cards, the round id, the turn deadline, the round history of chain events, the shoe copy, the pot number, the last change of the pot and the status bar. The status bar shows the last Timeout as "sent" while the prediction holds that Timeout (*Timeout status*).

Each number shows one state only (*Visual style*). A predicted number shows the predicted value, with the pending mark next to it. It never shows the confirmed value at the same time.

**Pending mark.** The pending mark is the status tag "pending":

- It has the neutral color and a dashed outline. It has no orange and no mark ⚠ (*Visual style*). It is text, so a value is not marked by color alone.
- Its hint in place 1 (below) is "The backend predicted this state. The chain did not confirm it yet." It names no player, because the on-turn card never shows a message of a different player (intent 10). Its hint in places 2 to 4 is "Predicted from <messages>. The chain did not confirm it yet." `<messages>` lists each predicted message of the prediction, oldest first, in the form "<kind> of <player>", separated by ", ". `<kind>` is "Timeout", "Pass" or "Leave". An example is "Predicted from Timeout of Alice, Leave of Carol. The chain did not confirm it yet."
- It shows in these places:
  1. The header of the on-turn card on a predicted turn, and the "Timed out" overlay of a predicted Timeout.
  2. The status tags of each player row whose seat, player balance, turn label or skip mark in the shown copy differs from the confirmed copy.
  3. Next to the pot size, when the pot of the predicted copy differs from the pot of the confirmed copy.
  4. Below the caption of the seat ring, when the seats or the player on turn of the predicted copy differ from the confirmed copy.
- When a state message holds no prediction, the page shows no pending mark, in the same render.

**Estimated deadline.** The estimated deadline is the send time of the last predicted message that ends a round, plus the turn time of the table. `architecture.md`, *Predictions*, sets which predicted messages end a round. The estimated countdown is the time from the chain time to the estimated deadline, in whole seconds, in the form "≈ <s> s left". It never shows less than "≈ 0 s left". The confirmed `RoundStarted` event sets the turn deadline, so the countdown can change by some seconds at the confirmation.

**Predicted turn.** On a predicted turn, the turn screen of the on-turn card shows these parts:

- The header "<name>'s turn" with the seat and the pending mark.
- The time readout "≈ <s> s left", with the hint "Estimated from the send time of the <kind> plus the turn time. The round start on the chain sets the turn deadline." `<kind>` is the kind of the last predicted message that ends a round.
- The readouts Balance, Pot and Wallet, from the shown copy.
- The line "Waits for the chain to start this turn. The round start gives the gate cards and enables the bet controls, Pass and Shoot."

The screen shows no gate cards, no bet controls, no High or Low choice, no outcome tiles, no Pass and no Shoot. The Timeout overlay never covers a predicted turn, because a predicted turn has no turn deadline. When the confirmed `RoundStarted` event of the turn comes, the card shows the normal turn screen of that turn. When that round has adjacent gates, the card shows the adjacent-gates card.

**Predicted Timeout.** This rule applies when the prediction holds a Timeout with the round id and the player of the turn screen. Then the Timeout overlay of that turn shows the state Timed out with the pending mark. This also applies when the clock of the browser is before the turn deadline (*On-turn card*, **Timeout overlay**).

1. The button "Timed out, next round" works at once. A click acknowledges the Timeout of that round. The card then shows the shown turn: the predicted turn of the next player, or no turn.
2. When the confirmed Timeout of an acknowledged round comes, the card shows no second "Timed out" screen for it.
3. When the confirmation comes before the click, the overlay stays, and only the pending mark goes.
4. On a rollback of the Timeout, the acknowledgment of that round goes. The card shows the confirmed state: the turn screen of that turn, with the overlay state Waiting or Stuck when the turn is expired.

**Predicted Pass and Leave.** After a predicted Pass or a predicted Leave of the player on turn, the card shows the predicted turn of the next player at once, with no click. The reaction of a Pass of the card follows *Reactions*, **Card actions and a new screen**. So the result area of the row of that player shows it. A predicted Leave of a different player moves the row of that player to the bench players, with the pending mark, and changes no screen of the card.

**Blocked actions.** While the state message holds a prediction, the chain still has the confirmed copy. So the console disables each action whose chain check depends on a predicted change, until the chain confirms that change:

| Action | Disabled when | The chain would refuse it with |
|---|---|---|
| Shoot and Pass of the turn screen | The shown turn is a predicted turn. The predicted turn screen has no Pass and no Shoot (**Predicted turn**) | `1301 NotOnTurn` |
| The seat button with Leave | Its player is the player of a predicted turn | No code: the Leave would change the input of the prediction (`architecture.md` intent 9) |
| The seat button with Join | The predicted copy removed the seat of its player | `1200 AlreadySeated` |
| The seat button with Join | The confirmed copy has all max seats in use, and the predicted copy has a free seat | `1202 TableFull` |
| The button "Withdraw" of the row, and the Withdraw option of the Move DGS popover | The predicted copy removed the seat of its player | `1500 SeatedWithdraw` |

Each disabled control has the hint of *Disabled controls*. The hint names the predicted message that made the change: for a seat removal, the message that removed the seat. For a turn, the last predicted message that ends a round. When the confirmed copy no longer differs on that value, the control follows the confirmed copy. This applies after a confirmation and after a rollback. After a rollback of a seat removal, the player keeps the seat, and the seat button shows Leave.

**Rollbacks.** For each new rollback, the console runs these four steps and no other step. A rollback is rare (`architecture.md` intent 9), so the path needs no other mechanism:

1. Detect the rollback: a removed prediction with the outcome rolled back that the console did not have.
2. Show the confirmed state. The state message of the rollback already gives it: its prediction field holds no predicted value of that message.
3. Show the rollback line.
4. Add the rolled-back entry to the round history (*Round area*).

The removed predictions of the first state message of a table give rolled-back entries, but no rollback line. This is the same as the waiting screens of the first view of a table (*On-turn card*). A removed prediction with the outcome confirmed adds nothing to the page.

The reaction of an action of this browser follows *Reactions*. For example, a rolled-back Pass with the reason `exitCode` shows the refusal of the refused transaction with the same hash. A rolled-back Pass with the reason `messageExpired` shows `R3 MessageExpired` at the end of its time limit.

**Rollback line.** The rollback line is a line of the round area, directly below the Next step line. It is outside the on-turn card, so the card keeps one player (intent 10):

- It shows the newest rollback of the table in the form "⚠ Prediction rolled back: <kind> of <player>. <reason>". `<reason>` is the reason text below.
- It has one button, "Dismiss". A click hides the line and sends no message. A newer rollback shows the line again.
- It has the neutral color and no orange. It is a polite live region (`aria-live="polite"`).
- In the same render as the line, the overlay state, the seats and the turn follow the confirmed copy. For a rolled-back Timeout, the overlay shows Waiting, or Stuck with the reason of *On-turn card*, **Timeout overlay**.

| Reason | Reason text |
|---|---|
| `differs` | "The chain applied it with a different result, for example after a Join that came first." |
| `exitCode` | "The table refused it with <code> <name>." `<name>` is the name of the exit code (*Error texts*) |
| `roundChanged` | "The round on the chain changed before it arrived." |
| `messageExpired` | "It did not reach the chain before it expired: R3 MessageExpired." |
| `timeoutFailing` | "The Timeouts of this round fail with exit code <code>." `<code>` is the exit code of the state Timeout failing of the maintainer field |

The rolled-back entry shows the same reason text.

### Shoe copy

Serves intent 4 and `gameplay/round.md` intent 2.

The console keeps a shoe copy for each table. The copy uses only the events and the getters (*Code location*):

1. At the deploy, the shoe copy is a full shoe for the deck count of the table (`gameplay/cards.md`).
2. Each card value in a `RoundStarted` event and in a `RoundEnded` event removes one card of that value from the shoe copy.
3. Before the console removes the gate cards of a `RoundStarted` event, it applies the reshuffle rule of `gameplay/cards.md` to the shoe copy.

The number of cards in the shoe copy equals `cardsLeft` of `get_shoe()`.

### Open a table form

Serves intents 1, 11 and 12.

- The form offers four turn times: 5 s, 15 s, 30 s and 60 s. These are design values of the console. The table accepts a turn time up to 3600 s (`contracts/table.md`, *Start check*). So the form cannot cause `1006 TurnTimeTooLong`.
- The form has a blind field and one stepper for each of the deck count, the min players and the max seats. Each stepper goes one step past the values that the lobby accepts, so that the lobby can refuse a value: deck count 0 to 16, min players 1 to 11, max seats 1 to 11. A stepper button at the end of its range is disabled (see *Disabled controls*).
- The blind field follows the amount rules of *Reactions*.
- The open message carries the open minimum of the lobby. The chain connection computes it with the method of `contracts/lobby.md`, *Terms*. The lobby uses this TON for the deploy (`contracts/lobby.md`, *Open a table*).
- The console adds this TON to the open message by itself. The form shows no TON amount and no gas amount.
- The form keeps its field values when the tester leaves the lobby page and comes back, until the tester changes them or reloads the page.
- The result line of the form names the values of the open that it shows: the deck count, the min players, the max seats, the blind and the turn time. So the tester can tell the sent values from the current field values.
- The open button waits for the result of the last open of the console: a `TableOpenRefused` message, a `TableDeployBounced` message or an event `TableOpened`, with the `queryId` of that open (see *Disabled controls*).
- The expiry time of an open is the time of the open plus the open bounce window (`contracts/lobby.md`, *Terms*). In simulated mode, the chain connection reads the time of the open from the lobby transaction of the open. In testnet mode, it reads it from the open results of the console messages (`architecture.md`, *Console object*).
- When the chain time passes the expiry time of the last open with no result, the console enables the open button again. The result line of the form shows the reaction `C8 OpenNoReply` (see *Reactions*).
- In testnet mode, the console messages can hold no lobby transaction for an open, for example when the message never reached the chain. Then the open ends as each other action of a player wallet ends (*Reactions*, **Results of an accepted message in testnet mode**). 10 s after the expiry time of its message, the result line shows `R3 MessageExpired`, and the open button is enabled again.
- In testnet mode, the turn time choice 5 s has the hint "5 s is too short in testnet mode. A waiting screen on the on-turn card can leave the next player too little time to act." (*On-turn card*, **Turn time and waiting screens**).
- In testnet mode, a `TableDeployBounced` can have no exit code (`architecture.md`, *Console object*). Then the result line of the form shows the mark ⚠ and `TableDeployBounced`, with no code and no `TableOpenRefused`. The why line is "Why: The deploy of the table bounced. The backend could not read the exit code of the failed table transaction." The fix line is "Fix: Open a new table." The open log shows `TableDeployBounced` with no code.

### Timeout status

Serves intents 1, 2 and 3.

The page never controls the maintainer. The page has no control that sends a Timeout, in each mode.

- **Simulated mode:** the simulated maintainer sends each Timeout (see *Simulated maintainer*).
- **Testnet mode:** the backend holds the maintainer key and sends each Timeout (`architecture.md`).

After the table confirms a Timeout, the turn already moved to the next player. So the status bar of a table page shows two Timeout values:

1. **Current turn:** "Timeout due at <time>" while a turn waits, or "no turn". The status bar reads the turn deadline from the contracts.
2. **Last Timeout:** the state of the last Timeout of the table, "sent" or "confirmed", with its round id. Before the first Timeout of the table, the value is "none".
   - "sent": the maintainer sent the Timeout, and the table did not confirm it yet. The status bar reads the send state from the chain connection. In testnet mode, the chain connection reads it from the last Timeout of the maintainer field (`architecture.md`, *State message*). In simulated mode, it reads it from the simulated maintainer.
   - "confirmed": the table accepted the Timeout. The status bar reads this from the contracts. In testnet mode, the chain connection reads it from the last Timeout of the maintainer field. The backend shows confirmed only after it found the transaction of the table for that Timeout (`architecture.md`, *In-flight marker*).

The chain connection gives the status bar the two Timeout values and no send, in each mode. So the status bar code is the same in both modes (intent 3).

### Maintainer status

Serves intents 1, 3 and 6.

The status bar of the lobby page and of each table page shows the maintainer status:

- The address of the maintainer wallet.
- The TON balance of the maintainer wallet.
- The number of Timeouts that the maintainer sent.
- The last Timeout: its round id, its send time, and its state, sent or confirmed (see *Timeout status*).
- The state of the maintainer:
  - **ok:** the balance is at least 10 times the Timeout reserve.
  - **low:** the balance is at least the Timeout reserve and less than 10 times the Timeout reserve.
  - **too low:** the balance is less than the Timeout reserve. The maintainer cannot send a Timeout.
  - **connecting:** testnet mode only. The console got no console message yet. The status bar shows this state with no mark ⚠.
  - **lost contact:** testnet mode only. The backend could not read the maintainer wallet (`architecture.md`, *Console object*), or 10 s passed with no console message. The 10 s start again at each console message, at each open of the console channel and at each connect attempt of the console channel. So a backend that never answers also gives lost contact. The 10 s is a design value of the console. The 10 s rule applies to the console channel, not to the state messages of a table. The 10 s do not run while the console channel is paused (`architecture.md`, *Idle connections*). They start again at the change to active. So an idle page shows no false "⚠ lost contact".
  - **Timeout failing:** testnet mode, table page only. The table object stopped its Timeouts for the current round id after 3 failed Timeouts (`architecture.md`, *Timeout scheduling*). The status bar shows the exit code of the last failed Timeout. The chain connection reads this state from the maintainer field of the state message. It takes the place of each other state on that table page.

The factor 10 is a design value of the console.

Each Timeout costs the maintainer wallet TON. The Timeout carries the minimum TON of a Timeout. The table returns the unused part (`contracts/table.md`, *Gas and fees*). The gas and the fees stay spent.

The chain connection gives the status bar the maintainer status, in each mode:

- **Simulated mode:** the chain connection reads the maintainer status from the simulated maintainer and the simulated chain. The status bar shows the maintainer faucet (see *Test controls*).
- **Testnet mode:** the chain connection reads the maintainer status from the console messages (see *Chain connection*). On a table page, it reads the state Timeout failing from the maintainer field of the state messages of that table. The status bar shows no faucet.

The maintainer status has the same shape in both modes. So the status bar code is the same in both modes (intent 3).

### Simulated maintainer

Serves intents 1, 2, 4 and 6, and principle 9.

The simulated maintainer is in the chain connection of simulated mode. It acts as the backend does (`architecture.md`, *Timeout flow*):

1. After each transaction on the simulated chain and after each tick, it reads the upkeep state of the table through the upkeep interface (`contracts/table.md`). A move of the chain time control also runs a tick (see *Chain time*). With a block interval above 0, it reads the upkeep state after each block and after each move of the chain time control (see *Blocks*).
2. When a turn waits and the chain time is at or after the turn deadline, it reads the TON balance of the maintainer wallet. When the balance is at least the Timeout reserve, it sends a Timeout from the maintainer wallet of the simulated chain. The Timeout holds the current round id and carries the minimum TON of a Timeout.
3. The table checks this Timeout as it checks each Timeout (`gameplay/round.md` intent 6).

With a block interval above 0, the Timeout goes on the list of the next block, as each send does (*Blocks*). Until the trace of that Timeout ends, the simulated maintainer sends no second Timeout for the same table and round.

When the balance is less than the Timeout reserve, the simulated maintainer sends no Timeout. The turn stays expired, and the game waits. The tester can press the maintainer faucet (see *Test controls*). The faucet transfer is a transaction on the simulated chain. So after this transaction, or after the next tick, the simulated maintainer reads the upkeep state again and sends the Timeout.

The page has no control of the simulated maintainer. The chain connection gives the page no send of a Timeout and no access to the maintainer wallet. The maintainer faucet only adds TON to the maintainer wallet. It does not decide when a Timeout goes.

In simulated mode, a turn expires in one of two ways. In both ways, only the simulated maintainer sends the Timeout:

- The player on turn does not act, and the chain time reaches the turn deadline in real time.
- The tester moves the chain time past the turn deadline with the chain time control, for a timeout on demand (intent 4).

### Test controls

Serves intents 4, 5 and 6.

In simulated mode only, the console shows three more controls:

- **Next cards:** sets the cards of the next round through `SetNextCards` to the test table (see *Next cards control*).
- **Chain time:** moves the chain time forward by an amount that the tester chooses, for example past the turn deadline (see *Chain time*). It sends no message.
- **Faucet:** two buttons in each player wallet row of the lobby page, "+10 TON" and "+100 DGS". "+10 TON" adds 10 TON to that player wallet on the simulated chain. "+100 DGS" mints 100 DGS through the jetton master to the jetton wallet of that player. These amounts are design values of the console, not rules of the contracts. The faucet sends no message to a table.

  The faucet also covers the maintainer wallet. The status bar of the lobby page and of each table page has the button "Faucet +10 TON". It adds 10 TON to the maintainer wallet on the simulated chain. This amount is a design value of the console. The maintainer faucet sends TON only. It gives the page no access to the maintainer key and no send of a Timeout.

In testnet mode, the console shows none of these controls.

### Next cards control

Serves intent 4.

The next cards control exists only in simulated mode. It is the button "Next cards…" in the test controls of a table page. The button opens a small popover below the button. The popover is not a drawer and not a full modal.

The button is enabled only on the page of the test table. On the page of a lobby table, the button is disabled. Its hint tells the tester that the table runs the production build, which has no next-card queue, and that the page of the test table has the control (see *Disabled controls*).

The control sets the cards of the next round only. The popover has these parts:

1. **Presets:** 4 buttons. Each button fills the 3 rank selects. The ranks are design values of the console. The table gives each rank by its name (A, 2 to 10, J, Q, K):

   | Preset | Gate 1 | Gate 2 | Hit card |
   |---|---|---|---|
   | Inside | 3 | 9 | 5 |
   | Post | 3 | 9 | 9 |
   | Equal (equal gates) | 6 | 6 | 8 |
   | Adjacent (adjacent gates) | 5 | 6 | none |

2. **Rank selects:** 3 selects, Gate 1, Gate 2 and Hit card. Each select offers the ranks A to K. When the gate ranks are adjacent, the Hit card select is disabled (see *Disabled controls*).
3. **Result line:** the 3 cards and the outcome that they cause, in the terms of `gameplay/round.md`:
   - A hit card between the gates: win 1× the bet.
   - A hit card outside the gates: lose 1× the bet.
   - A hit card on a post: lose 2× the bet.
   - Equal gate ranks: the result of High and the result of Low (win or lose 1× the bet).
   - Equal gate ranks and a hit card of the same rank: lose 3× the bet.
   - Adjacent gate ranks: no move and no hit card.

   With a waiting turn, the line has two parts: the hit card of the waiting turn is random, and the next round gets the cards of the popover and their outcome. The line has the form "this turn: random; next round: <cards> · <outcome>". The line reads the state of the table each time that it shows.
4. **Send:** sends `SetNextCards` with the cards in the order of the draws: Gate 1, Gate 2, Hit card. With adjacent gate ranks, the console sends only the 2 gate cards. With a waiting turn, the console puts the filler first in the list (see **Send during a waiting turn** below).
5. **Clear:** sends `SetNextCards` with an empty list. The empty list clears the queue (`contracts/test-table.md`).
6. **Queue status line:** the state of the queue on the chain, from the queue copy:
   - **set:** the queue copy holds a card. The line shows the number of cards. When the first card of the queue copy is the filler, the line shows the filler apart from the other cards.
   - **empty:** the queue copy holds no card. The line tells the tester that the draws use `random()`.
7. **Message result:** after Send or Clear, the popover shows the result of the message: accepted, or the reaction to the refusal (see *Reactions* and `contracts/test-table.md`).

When the queue copy holds a card, the button "Next cards…" shows a mark.

**Send during a waiting turn.** The table draws the gate cards of the next round in the same message that ends a turn (`contracts/table.md`, *Turn advance*). So a turn almost always waits when the tester presses Send, and the first draw from the queue is the hit card of that turn. The console adds the filler, so that the cards of the popover deal the next round:

1. At the moment of Send, the console reads the state of the table. It decides only from that state.
2. When no turn waits, for example before the first round, the console sends no filler.
3. With a waiting turn, the console first picks the card values of the cards of the popover with the suit rule (see **Suits** below).
4. Then the console picks the filler at random from the cards that the shoe copy holds, less one card for each card value of step 3.
5. The `SetNextCards` list is the filler, then the cards of step 3 in the order of the draws.

The filler is never a card that step 3 needs. So with the filler first in the list, the suit rule gives the same card values as in step 3. The waiting turn draws the filler as its hit card, and the next round draws the cards of step 3. So the console decides the hit card of the waiting turn, at random. The tester does not choose it.

**A waiting turn with no hit draw.** Only a Shoot draws a hit card. A Pass, a Timeout and a Leave of the player on turn end the turn with no hit draw (`contracts/table.md`, *Message checks*). Each of them runs the turn advance in the same message. So the next round would draw the filler as its first gate card. To keep the cards of the popover for the next round, the chain connection of simulated mode does these steps before each Pass, Timeout and Leave of the player on turn to the test table:

1. The chain connection reads the queue copy.
2. When the first card of the queue copy is the filler, the chain connection first sends `SetNextCards` with the queue copy less its first card. It sends this message from the same wallet as the Send of the popover.
3. Then the chain connection sends the Pass, the Timeout or the Leave. No tick runs between the two messages. With a block interval above 0, both external messages go on the list of one block, the `SetNextCards` first. Each hop keeps the order of the list, so the table runs the `SetNextCards` first (*Blocks*).

So the cards of the popover still deal the next round. The tester presses no control for this `SetNextCards`. The chain connection records it as it records each other message, and the message result of the popover shows its result.

The table can refuse the Pass, the Timeout or the Leave of step 3. Then the turn still waits, and its hit draw takes the first card of the queue. So the chain connection sends `SetNextCards` again, with the list that the queue copy held before step 2. That list has the filler first, then the other cards. It sends this message from the same wallet. It sends it only when the turn of the guarded player in that round still waits: the round id is the same, and the turn is still for that player. The queue copy then marks the filler again (**Queue copy**, step 1). So the queue copy and the queue match again, and the filler is again the hit card of the waiting turn. With a block interval above 0, the Timeout of the maintainer can run before the refused message. Then the turn no longer waits, and the chain connection sends no second `SetNextCards`.

**Suits.** The tester picks only ranks. The console picks the suit of each card in the order of the draws:

1. The card value of a card is `rank + 13 × s`, with the suit index `s` from 0 to 3.
2. For each card, the console takes the lowest `s` that the shoe copy holds. The cards before it in the list count as removed.
3. So each repeat of a rank in the list gets the next suit. In a table with 1 deck, no card value repeats.
4. So `SetNextCards` from the console does not fail with `1702 NotInShoe` while the shoe copy holds the cards.

When the shoe copy holds no card of a rank, the console sends the card value with `s` = 0. The table refuses it with `1702 NotInShoe`, and the popover shows the reaction (see *Reactions*).

**Queue copy.** The console keeps the queue copy, because TestGameTable has no getter for the queue:

1. When the table accepts `SetNextCards`, the queue copy becomes the list of the message. The queue copy changes at the table transaction of that `SetNextCards`, in fold order with the other messages. When the list starts with a filler, the console marks the first card of the queue copy as the filler. Else no card of the queue copy has the filler mark.
2. When the shoe copy removes a card (*Shoe copy*, step 2), the console also removes the first card of the queue copy, with its filler mark. An empty queue copy stays empty.

### Wallets

Serves intent 1.

- Each player wallet of the console is a custodial test wallet.
- In simulated mode, the console keeps the keys of the custodial test wallets only in memory. It writes no key to the storage of the browser or to a file.
- In simulated mode, the maintainer wallet is a wallet of the simulated chain. Only the simulated maintainer sends messages from it. The page has no access to it. A TON transfer into the wallet, for example from the maintainer faucet, is not access to it.
- In testnet mode, the console stores the private keys of the 5 test player wallets in the `localStorage` of the browser. After a reload, the console reads the keys again, so the wallets stay the same. On TON testnet, the tester sends testnet TON to each wallet one time.
- In the local demo, the console uses the fixed test keys. When `localStorage` holds no keys, the console of the local demo writes the fixed test keys to `localStorage` in place of 5 new keys. This also applies after a clear of the keys. The sandbox chain funds these wallets when it starts, so the viewer creates no wallet and sends no TON and no DGS.
- Only the console build of the local demo holds the fixed test keys. The console build for TON testnet holds no fixed key.
- In testnet mode, the lobby page shows a warning: these keys are test keys, and they must never hold real money. The lobby page also has an export of the keys and a clear of the keys. A clear removes the keys from `localStorage`. The console then creates 5 new test player wallets.
- The clear asks for a confirmation in the Test keys panel. No modal opens:
  1. The first click on "Clear keys" changes the button row to the text "⚠ Clear the 5 keys? The wallets and their TON and DGS are lost for this browser. Export the keys first to keep them." and three buttons: "Export keys", "Clear the keys" and "Cancel". The focus moves to "Cancel".
  2. "Clear the keys" removes the keys. "Cancel" and Esc show the normal row again, and the keys stay.
  3. When the console cannot read the stored keys, one click on "Clear keys" removes them with no confirmation.
- When the console cannot read the stored keys, it disables each control that sends from a player wallet, also the open button (*Disabled controls*).
- In testnet mode, the console holds no maintainer key.
- In testnet mode, the 5 test player wallets and the maintainer wallet are wallets of the version v5r1, with the wallet id of testnet: global id −3, workchain 0 and subwallet 0. The relay accepts a BOC only to a wallet with the code of wallet v5r1 (`architecture.md`, *Player message relay*, check 1). Before the code uses a different wallet version, this spec must name that version.
- A testnet key of the console never holds real funds.

The test keys in `localStorage` are a known security limit. The README has a heading `## Known risks`. The text under that heading states this risk and the fix for a production version (principle 7). The fix: each real player uses an own wallet, for example through TON Connect, and the console never holds a key.

### Hosting

Serves intent 1.

The console is a static app on Cloudflare Workers Static Assets. The local demo serves the console build from the local machine (see *Local demo*).

### Local demo

Serves intent 9.

1. The command `bun run demo:local` at the repo root starts the local demo. Before it, the viewer runs `bun install`.
2. When `contracts/build` holds no output of the Acton build, the command runs `acton build` first.
3. The command starts three parts in this order: the toncenter adapter with the sandbox chain, the backend, and the console build in testnet mode. The backend runs with `cf dev --mode fullstack`, and the console with `vite preview`. Each part starts after the part before it is ready.
4. The backend runs on the local machine (`architecture.md`, *Backend platform*, *Local run*).
5. The adapter deploys the jetton and GameLobby on the sandbox chain. It funds the maintainer wallet and the wallets of the fixed test keys (see *Wallets*). It writes the bindings of the backend to `apps/backend/.env.fullstack`.
6. When the console is ready, the command prints its URL.
7. The command uses its own fixed ports. They are different from the ports of the full-stack test, so the local demo and the full-stack test can run at the same time.
8. On SIGINT (Ctrl-C) or SIGTERM, the command stops all three parts. No process of the three parts runs after the command exits.
9. The chain time of the sandbox chain follows the wall clock at each request to the adapter. So a turn expires in real time, and the backend sends the Timeout from the maintainer wallet, as on TON testnet. As in each testnet mode, the console has no chain-time control and no next-cards control.

### Visual style

Serves intent 1.

- The page has a dark theme.
- The page has one accent color, orange. It marks only the primary action and the selected state. The page has no second accent color.
- A win and a loss use neutral colors, not green and red.
- The text font is Geist. Each number uses Geist Mono.
- A button has a height of 32 px, 40 px or 48 px.
- A corner radius is 8 px or 12 px.
- Each number on the page shows one state only.
- A warning has the mark ⚠ and a neutral color.
- The page never blocks a bad value that a contract checks. The contract refuses the value, and the page shows the reaction: the error code, its name, the why line and the fix line (see *Reactions* and `contracts/table.md`, *Error codes*).

### Reactions

Serves intents 8, 10 and 12.

Each action that a control sends gets a visible result next to that control. No press is silent. A control that sends no message, for example the button of a waiting screen, shows its result as the change of the page that its section sets. For an action, the reaction shows these texts:

1. While the message of the action waits for its result, the reaction shows "sending".
2. When the contract accepts the action and the action changes the state of the table, the reaction shows "ok". For a Deposit or a Withdraw of the Move DGS popover, the change of the player balance follows "ok" (*Move DGS popover*, result).
3. When the contract accepts the action and the action changes no balance, no seat and no turn, the reaction shows "ok · no change" and a why line.
4. When a contract or the console refuses the action, the reaction shows three lines:
   - The code and its name, after the mark ⚠ (*Visual style*). For example: `⚠ 1203 JoinBelowBlind`.
   - The why line: "Why: ", then the why text of the code in *Error texts*.
   - The fix line: "Fix: ", then the fix text of the code in *Error texts*.
5. When the last open of the console gets no result before its expiry time (*Open a table form*), the reaction shows the same three lines as a refusal, with the code `C8 OpenNoReply`.

The console puts the current value in place of each value slot. A refused message changes nothing, so the console reads the values from the state after the refusal. A DGS amount shows in the format of the page. A time shows with hours, minutes and seconds, as in the status bar.

The reaction shows in the area of the control that caused it:

| Control | Place of the reaction |
|---|---|
| The seat button of a player row | The result area of that row |
| Pass and Shoot of the on-turn card | Below Pass and Shoot, while the card shows the turn screen of the round of the action. Else the result area of the row of the player of the action, with "(card)" after the action name, for example "Shoot (card) · sending". |
| Deposit and Withdraw of the Move DGS popover | In the popover, below the amount field (*Move DGS popover*). The result area of the row shows the same code and name. |
| The open button of the Open a table form | The result line of the form. The open log shows the same code and name. |
| Send and Clear of the next cards control | The message result of the popover |

The reaction stays until the next action of the same row, popover or form. A reaction of Pass or Shoot of the on-turn card stays until the next Pass or Shoot of the card from the same player at the same table.

**Card actions and a new screen.** The pending state and the reaction of Pass and Shoot of the on-turn card belong to the table, the round id of the turn screen that sent them and the player of that screen (intent 10). A card action of a different player never replaces them. When the card shows a different screen before the result, the card shows no spinner and no reaction of that action. Its Pass and Shoot are enabled. The result area of the row of the player of the action shows the pending state and the reaction.

**Screen reader.** Each reaction area is a polite live region (`aria-live="polite"`). A screen reader reads a new reaction with no move of the focus.

**Pending actions.** Each control of the table above shows a spinner from the press to the result of its action: the chain result or a refusal. During that time, the control is disabled. Its hint shows while it is disabled (*Disabled controls*). The submit button of the Move DGS popover also shows the text "Confirming…" during that time (*Move DGS popover*). The open button shows the spinner until the reply of the lobby to the open (*Open a table form*), or until `C8 OpenNoReply`. The open log shows each open that waits for its result as a row with a spinner. These rules apply in both modes.

**Results in simulated mode.** With a block interval above 0, the result of an action comes at the finality block of its trace (*Blocks*). Until that block, the reaction shows "sending", and the control shows its pending state. With a block interval of 0, the result comes in the send.

**Results of an accepted message in testnet mode.** In testnet mode, the relay accepts a message before the chain applies it. So the pending state of an action ends in one of three ways:

1. A state message of the table holds an event with the hash of the message of the action (`architecture.md`, *State message*). The action succeeded, and the reaction shows "ok".
2. A state message of the table holds a refused transaction with that hash. The reaction shows the refusal (see **Refused transactions in testnet mode** below).
3. 10 s after the expiry time of the message, no state message holds such an event or such a refused transaction. The expiry time is 60 s after the signing (*Chain connection*). A message cannot reach the chain after its expiry time. The 10 s give the reads of the backend time to find a message that reached the chain just before the expiry time. So the message did not reach the chain. The reaction shows `R3 MessageExpired`, and the button is enabled again. So the spinner of an action lasts at most 70 s.

**Refused transactions in testnet mode.** The relay returns the hash of each message that it sends. The state messages of a table hold the refused transactions of that table, each with the hash of its message (`architecture.md`, *State message*). When a refused transaction has the hash of the message of an action, the console matches it to that action. The reaction of that action then shows the refusal of the exit code of the transaction, as item 4 sets, in place of "ok". This includes a failed transaction on the trace before the table, for example `47 BalanceError` of the jetton wallet at a Deposit (misuse case 20). So a Deposit above the wallet balance shows `47 BalanceError` in testnet mode too, not `R3 MessageExpired`.

**Reaction layout.** A reaction of any length never moves the other parts of its row or its form:

- The result area of each player row has the same fixed place and the same fixed width in each row. Long text wraps inside the result area. So the parts of all player rows, for example the balance readouts, the Move DGS buttons and the seat buttons, line up in columns.
- On a refusal, the result line of the Open a table form shows `TableOpenRefused`, the separator "·", the mark ⚠, the code and its name on one line, for example `TableOpenRefused · ⚠ 1005 BlindZero`. These parts never wrap apart. The why line and the fix line show below that line. The result line of `C8 OpenNoReply` has no `TableOpenRefused` and no separator, because the lobby sent no message.

**Console refusals.** The console refuses an action before the send only for a value that no contract checks. So a console refusal never replaces a check of a contract (*Visual style*). The console has three kinds of console refusal:

1. **Amount text.** The amount field of the Move DGS popover, in each direction, and the blind field each hold a DGS amount as text. A text that no message can carry gets a console refusal. The console runs these checks in this order on the text with no space at its start or end:
   1. A leading "-", then a number: `C2 NegativeAmount`.
   2. A number with more than 9 decimals: `C3 TooManyDecimals`.
   3. A text that is not a number: `C1 NotAnAmount`. A number is one or more digits, then optionally a point and one or more digits. So an empty text, "abc", "1,5", "1.2.3" and ".5" are not numbers.
   4. In the amount field of the Move DGS popover, an amount of 0: `C7 ZeroAmount`. No contract refuses an amount of 0, and the action would change no balance. The blind field skips this check, because the lobby refuses a blind of 0 with `1005 BlindZero`.
   5. An amount above the largest `coins` value of a message, 2^120 − 1 smallest units (1329227995784915872903807060.280344575 DGS): `C4 AmountTooLarge`.
2. **Wallet TON.** Before each send from a player wallet, the chain connection reads the TON balance of that wallet. It compares the balance with the TON of the message plus the wallet fee reserve. The TON of the message is the TON that the console adds to it: the minimum TON of the message (see *Chain connection*), the TON of a deposit, or the open minimum. When the balance is less, the chain connection sends nothing and returns `C5 WalletTonLow`. The wallet could not pay for the message, so no contract sees it.
3. **Stale screen.** A Shoot message and a Pass message hold no round id, so the table cannot tell which screen the tester saw. The on-turn card gives the chain connection the round id of its turn screen with each Shoot and each Pass. In the same send slot (*Chain time*, step 4), the chain connection compares that round id with the current round id of the table. When they differ, it sends nothing and returns `C6 StaleScreen`. In testnet mode, the chain connection uses the round id of the last state that it read. A Shoot or a Pass of the card can wait for its result. Then the chain connection also refuses each Shoot and each Pass of the card of the same table and the same round id with `C6 StaleScreen`. The relay accepts a message before the chain applies it, so the last read state can still show the old round.

The chain connection records no message for a console refusal.

**Relay results.** In testnet mode, the chain connection sends each signed message to the relay (*Chain connection*). When the relay refuses the message, the chain connection returns `R1 RelayRefused`, with the reason of the relay. When the chain connection cannot reach the relay, or the relay gives no answer within 10 s (*Chain connection*), it returns `R2 BackendUnreachable`. The testnet codes of *Error texts* hold the rows of these codes.

**Table read failure.** In testnet mode, the backend can close the WebSocket of a table with 4001 `readFailed` (`architecture.md`, *Backend messages*). Then the table page shows the reaction `R4 TableReadFailed` above the table area, with its why line and its fix line. A table whose first load failed has no state, so the page shows no round area for it. The console connects again 10 s later. The reaction stays until the next connect of that WebSocket that gives a state message. Then the reaction clears.

**Version mismatch.** The version check applies to each action of a player wallet: Join, Leave, Shoot, Pass, Deposit and Withdraw. Before each such send, the chain connection compares the MAJOR.MINOR of the table with the MAJOR.MINOR of the console (`versioning.md`, *Checks of the web client*). When they differ, it sends nothing and returns `-1 VersionMismatch`. The chain connection records no message.

In testnet mode, the chain connection first compares the MAJOR.MINOR of the backend with the MAJOR.MINOR of the console. It reads the version of the backend from the hello message of the WebSocket of the table (`versioning.md`, *Checks of the web client*). When they differ, it sends nothing and returns `-1 BackendVersionMismatch`. The chain connection records no message.

**Table not ready.** A table whose version is 0.0.0 is not ready (`versioning.md`, *Terms*). It is never a version mismatch and never out of date. The lobby list entry and the table page of that table show the table state "not ready". The console disables each action of a player wallet on that table (see *Disabled controls*). So the console sends no message of a player to it, and it needs no console refusal for it.

Two sends have no version check:

- The next cards control sends `SetNextCards` to the test table with no version check.
- The simulated maintainer sends each Timeout with no version check, also to a table with a different MAJOR.MINOR (`versioning.md`, *Timeout across versions*).

### Error texts

Serves intent 8.

This table holds one row for each code that an action of the console can cause. The value slots are:

- `<player>`: the player name of the wallet that sent the action. `<onTurn>`: the player name of the player on turn.
- `<balance>`: the player balance. `<wallet>`: the wallet balance. `<amount>`: the amount of the action. `<short>`: the amount that is missing, as the row sets it.
- `<blind>`, `<pot>`, `<bet>` and `<maxBet>`: the blind, the pot, the bet amount and the max bet. `<k>`: 2 when the gate ranks differ, 3 when they are equal. `<loss>`: `<k>` × the bet.
- `<seats>`: the number of seated players. `<place>`: the place of the seat of `<player>` in the seat order. `<missing>`: the min players less the seated players.
- `<deckCount>`, `<minPlayers>` and `<maxSeats>`: the values of the table, or of the Open a table form for a lobby code.
- `<deadline>`: the turn deadline. `<time>`: the chain time.
- `<rank>`: the rank of the refused card.
- `<text>`: the text of the amount field. `<decimals>`: the number of digits after the point.
- `<ton>`: the TON balance of the player wallet. `<action>`: the name of the action. `<messageTon>`: the TON of the message. `<need>`: `<messageTon>` plus the wallet fee reserve.
- `<shown>`: the round id of the turn screen. `<round>`: the current round id of the table.
- `<tableVersion>`: the MAJOR.MINOR of the table, from its version getter. `<consoleVersion>`: the MAJOR.MINOR of the console build (`versioning.md`, *Checks of the web client*).
- `<expiry>`: the expiry time of the open (*Open a table form*), or of the message for `R3 MessageExpired`.
- `<error>`: the reason that the relay returned. `<backendVersion>`: the MAJOR.MINOR of the backend, from its hello message.

| Code | Name | From | Why | Fix |
|---|---|---|---|---|
| -1 | `VersionMismatch` | console | The table has version `<tableVersion>`. The console has version `<consoleVersion>`. The console sends no action of a player wallet to a table with a different MAJOR.MINOR. | Use a table of version `<consoleVersion>`. Or use a console build of version `<tableVersion>` for this table. |
| 47 | `BalanceError` | jetton wallet | The wallet of `<player>` holds `<wallet>` DGS. The Deposit asks for `<amount>` DGS. | Deposit `<wallet>` DGS or less. Or press "+100 DGS" for `<player>` on the lobby page. |
| 1000 | `DeckCount` | lobby | The deck count is `<deckCount>`. The lobby accepts 1 to 15. | Set the deck count to a value from 1 to 15. |
| 1001 | `MinPlayers` | lobby | Min players is `<minPlayers>`. The lobby accepts 2 or more. | Set min players to 2 or more. |
| 1002 | `MaxSeats` | lobby | Max seats is `<maxSeats>`. The lobby accepts 10 or fewer. | Set max seats to 10 or fewer. |
| 1003 | `MinAboveMax` | lobby | Min players `<minPlayers>` is more than max seats `<maxSeats>`. | Set min players to `<maxSeats>` or less, or set more max seats. |
| 1005 | `BlindZero` | lobby | The blind is 0. A bet of 0 is never legal, so the blind must be more than 0. | Set a blind above 0. |
| 1201 | `NotSeated` | table | `<player>` has no seat at this table. | Press Join first. |
| 1202 | `TableFull` | table | All `<maxSeats>` seats are in use. | Wait for a Leave, or open a table with more seats. |
| 1203 | `JoinBelowBlind` | table | The table balance of `<player>` is `<balance>` DGS. A Join needs one blind: `<blind>` DGS. | Deposit `<short>` DGS or more, then press Join. `<short>` is `<blind>` less `<balance>`. |
| 1300 | `NoTurn` | table | No turn waits. The table has `<seats>` seated players and needs `<minPlayers>`. | Join `<missing>` more players. |
| 1301 | `NotOnTurn` | table | The turn is with `<onTurn>`, not with `<player>`. | Press Shoot or Pass on the on-turn card of `<onTurn>`. |
| 1302 | `TurnExpired` | table | The turn deadline was `<deadline>`. The chain time is `<time>`. | Wait for the Timeout. Then the next turn starts. |
| 1400 | `BetBelowBlind` | table | The bet is `<bet>` DGS. The blind is `<blind>` DGS. | Set a bet of `<blind>` DGS or more, for example with Min. |
| 1401 | `BetAbovePot` | table | The bet is `<bet>` DGS. The pot is `<pot>` DGS. | Set a bet of `<maxBet>` DGS or less, for example with Max. |
| 1402 | `BalanceTooLow` | table | The bet is `<bet>` DGS. A loss can cost `<k>`× the bet: `<loss>` DGS. The balance is `<balance>` DGS. | Set a bet of `<maxBet>` DGS or less, for example with Max. Or deposit `<short>` DGS. `<short>` is `<loss>` less `<balance>`. |
| 1500 | `SeatedWithdraw` | table | `<player>` has seat `<place>`. A seated player cannot withdraw. | Press Leave, then withdraw. |
| 1501 | `AboveBalance` | table | The Withdraw asks for `<amount>` DGS. The balance of `<player>` is `<balance>` DGS. | Withdraw `<balance>` DGS or less. |
| 1702 | `NotInShoe` | test table | The shoe holds no card of rank `<rank>`. | Pick a rank that the shoe holds. |
| C1 | `NotAnAmount` | console | "`<text>`" is not a number. A DGS amount is digits with an optional point, for example 2.5. | Type a number, for example 2.5. |
| C2 | `NegativeAmount` | console | "`<text>`" is less than 0. | Type an amount of 0 or more. |
| C3 | `TooManyDecimals` | console | "`<text>`" has `<decimals>` decimals. DGS has 9 decimals. | Type 9 decimals or fewer. |
| C4 | `AmountTooLarge` | console | "`<text>`" is more than the largest amount that a message can carry. | Type a smaller amount. |
| C5 | `WalletTonLow` | console | `<player>` holds `<ton>` TON. The `<action>` needs `<need>` TON: `<messageTon>` TON for the message and 0.01 TON for the wallet fee. | Press "+10 TON" for `<player>` on the lobby page. |
| C6 | `StaleScreen` | console | This screen shows round `<shown>`. The chain is at round `<round>`, or a Shoot or a Pass of round `<shown>` waits for its result. | Read the current screen, then act again. |
| C7 | `ZeroAmount` | console | The amount is 0 DGS. The `<action>` must move an amount greater than 0. | Type an amount greater than 0. |
| C8 | `OpenNoReply` | console | The lobby got no reply from the table before the open expired at `<expiry>`. The table may stay without its jetton wallet. | Open a new table. |

**Testnet codes.** These codes occur only in testnet mode. The misuse tests of simulated mode do not cover them. The browser tests of testnet mode with a fake backend cover them (*Acceptance criteria*).

| Code | Name | From | Why | Fix |
|---|---|---|---|---|
| -1 | `BackendVersionMismatch` | console | The backend has version `<backendVersion>`. The console has version `<consoleVersion>`. The console sends no action of a player wallet through a backend with a different MAJOR.MINOR. | Use a backend of version `<consoleVersion>`. Or use a console build of version `<backendVersion>`. |
| R1 | `RelayRefused` | relay | The relay of the backend refused the message: `<error>`. | Report it as a defect, with the reason. |
| R2 | `BackendUnreachable` | console | The console could not reach the relay of the backend, or the relay gave no answer within 10 s. | Check that the backend runs and that this browser has a network connection. Then act again. |
| R3 | `MessageExpired` | console | The message of the `<action>` did not reach the chain before it expired at `<expiry>`. 10 s after that time, the console still had no event and no refusal of it. | Act again. When this repeats, check that the backend runs. |
| R4 | `TableReadFailed` | backend | The backend could not read the table from the chain, also after its tries. | Wait: the console connects again in 10 s. When this repeats, check that the backend runs and that the TON HTTP API answers. |

In testnet mode, the page has no faucet. So a fix text leaves out each faucet step. In testnet mode:

- The fix text of `C5 WalletTonLow` is "Send TON to `<address>`", with the address of the player wallet.
- The fix text of `47 BalanceError` is "Deposit `<wallet>` DGS or less."

The console reads the name of a code of the jetton wallet from `contracts/jetton/contracts/errors.tolk`. The name of each code of the console and of the relay (`-1`, `C1` to `C8`, and `R1` to `R4`) comes from the tables of this section. Each other name comes from *Error codes* of `contracts/table.md` and from `contracts/test-table.md`.

No action of the console can cause the other codes of the contracts. The console adds the minimum TON to each message (`1100`, `1800`). Only the maintainer sends a Timeout (`1303`, `1304`, `1305`). The High or Low choice always has a value (`1403`). The seat button shows Join only for a player with no seat (`1200`). The form offers no turn time above 3600 s (`1006`). The next cards control sends at most 4 cards, each with a rank from A to K (`1700`, `1701`). When such a code shows, the reaction shows the code and its name, the why line "No action of the console causes this code." and the fix line "Report it as a defect, with the code."

### Disabled controls

Serves intents 8, 12 and 15.

Each control that the page disables has a hint. The hint shows when the pointer is on the control or when the control has the keyboard focus, also while the control is disabled. A disabled control stays in the tab order. The page marks it as disabled for assistive technology (`aria-disabled`) and ignores its press. The hint tells the tester why the control is disabled and what enables it. In the hints, `<step>` is the label of the quick step, and `<label>` and `<value>` are the label and the value of the stepper. The other value slots are the value slots of *Error texts*:

| Control | Disabled when | Hint |
|---|---|---|
| A quick step of the bet controls | Its amount is above the max bet | "`<step>` is `<amount>` DGS, above the max bet of `<maxBet>` DGS. A larger pot or a larger balance raises the max bet." |
| The bet controls and the High or Low choice | The deadline lock (*On-turn card*) | "The turn deadline is 2 s away or less. The next turn enables this control. Pass and Shoot stay enabled." |
| The Hit card select of the next cards control | The gate ranks are adjacent | "Adjacent gates draw no hit card. Pick gate ranks that are not adjacent to enable it." |
| The button "Next cards…" | The page of a lobby table | "This table runs the production build, which has no next-card queue. Open the page of the test table to set the next cards." |
| A stepper button of the Open a table form | The stepper is at the end of its range | "`<label>` stops at `<value>`, one step outside the values that the lobby accepts. Press the other button of the stepper." |
| The open button of the Open a table form | The last open waits for its result, and its expiry time has not passed (*Open a table form*) | "An open waits for the reply of the lobby. The reply enables the button. With no reply, the expiry of the open at `<expiry>` enables it." |
| The open button of the Open a table form | Testnet mode, before the first console message | "Connecting to the backend. The first console message enables this control." |
| The seat button and the Move DGS buttons of a player row, and Shoot and Pass of the on-turn card, of a table that is not ready | The version of the table is 0.0.0 (*Table not ready*) | "The table is not ready yet." |
| The seat button of a player row, Shoot and Pass of the on-turn card, and Send and Clear of the next cards control | Its action is pending (*Reactions*, **Pending actions**) | "The action of this button waits for its result. The result enables the button." |
| The submit button, the direction toggle, the amount field and the quick amounts of the Move DGS popover | Its Deposit or its Withdraw is pending (*Move DGS popover*, confirming state) | "The action of this button waits for its result. The result enables the button." |
| Max of the Move DGS popover | The balance line shows "—" (*Move DGS popover*) | "The console did not read this balance yet. The first read enables Max." |
| Shoot and Pass of the on-turn card | Testnet mode, and the player on turn has no key in this browser (*Page layout*, **Unknown player**) | "This browser has no key for `<onTurn>`. The browser that holds the key can act for this player." |
| The seat button and the Move DGS buttons of a player row, Shoot and Pass of the on-turn card, and the open button | Testnet mode, and the console cannot read the stored test keys | "The test keys in this browser are unreadable. Press "Clear keys" in the Test keys panel." |
| The seat button of a player row, the button "Withdraw" of a player row and the Withdraw option of the Move DGS popover | Testnet mode, and the action depends on a predicted change that the chain did not confirm yet (*Predictions*, **Blocked actions**) | "The chain did not confirm the `<kind>` of `<player>` yet. The confirmation enables this control." |

In testnet mode, `<expiry>` of an open with no lobby transaction is the expiry time of its message plus 10 s (*Open a table form*).

In the hint of a blocked action, `<kind>` is the kind of the predicted message that made the change, "Timeout", "Pass" or "Leave", and `<player>` is the player of that message (*Predictions*, **Blocked actions**).

The button "Withdraw" of the row, the Withdraw option and the submit button in Withdraw of a seated player are not disabled controls. The option and the submit button show muted text and a dashed outline with a hint, and a press sends the Withdraw (*Move DGS popover*, **Withdraw of a seated player**).

A player whose seat the predicted copy removed has no seat in the shown copy. So the row of the blocked actions applies to that player, and the rule of a seated player does not apply.

### Misuse cases

Serves intent 8 and MM2.

Each row is one misuse case of a person at the console. "Refused" names the code of the reaction (*Reactions*, *Error texts*). "Allowed" marks a case that the rules accept. For an allowed case, the column gives the visible result.

| # | Control | Action | Expected reaction |
|---|---|---|---|
| 1 | Player row | Join of a bench player whose player balance is less than one blind, also with no balance | Refused: `1203 JoinBelowBlind`. The seats stay unchanged. |
| 2 | Player row | Join of a seated player, also a second press of Join after the first Join has its result | Not possible: the seat button of a seated player shows Leave, and the button of a pending Join is disabled (*Page layout*, **Seat button**). After the result of a Join, the button shows Leave. `1200 AlreadySeated` never shows. |
| 3 | Player row | Join when the seated players equal the max seats | Refused: `1202 TableFull`. |
| 4 | Player row | Leave of a seated player whose message reaches the table after the table removed the seat, for example at the second Timeout in a row | Refused: `1201 NotSeated`. The row moves to the bench players, and its seat button shows Join. A bench player has no Leave (*Page layout*, **Seat button**). |
| 5 | Player row | Leave of the player on turn, also after the turn deadline | Allowed: Leave has no deadline check (`contracts/table.md`, *Message checks*). The row shows "ok" and moves to the bench players. The turn moves to the next player. |
| 6 | On-turn card | Shoot or Pass whose message reaches the table after the turn moved to a different player, for example after a Timeout | Refused: `1301 NotOnTurn`. The reaction shows in the place that *Reactions* sets for a card action. The player row has no Shoot and no Pass (*Page layout*). |
| 7 | On-turn card | Shoot or Pass whose message reaches the table after the turn ended with no next turn, because a seat removal left fewer seated players than the min players | Refused: `1300 NoTurn`. The reaction shows in the place that *Reactions* sets for a card action. |
| 8 | On-turn card | Shoot with a bet below one blind, set with − | Refused: `1400 BetBelowBlind`. |
| 9 | On-turn card | Shoot after a press of 25%, 50% or 75% whose amount is less than one blind | Refused: `1400 BetBelowBlind`. |
| 10 | On-turn card | Shoot with a bet above the pot, set with + | Refused: `1401 BetAbovePot`. |
| 11 | On-turn card | Shoot with different gate ranks and a bet that is at most the pot and more than half the player balance | Refused: `1402 BalanceTooLow`, with `<k>` 2. |
| 12 | On-turn card | Shoot with equal gate ranks and a bet that is at most the pot and more than one third of the player balance | Refused: `1402 BalanceTooLow`, with `<k>` 3. |
| 13 | On-turn card | Shoot with equal gate ranks and no choice | Not possible: the choice always has a value (*On-turn card*). Shoot sends the selected side, and the round history shows the result. `1403 ChoiceMissing` never shows. |
| 14 | On-turn card | Shoot of High on equal kings, or of Low on equal aces | Allowed (`gameplay/round.md`, *Result when the gate ranks are equal*). Before the Shoot, the tile of the win shows a chance of 0. After the Shoot, the round history shows a loss. |
| 15 | On-turn card | Shoot or Pass after the turn deadline, before the Timeout | Refused: `1302 TurnExpired`. |
| 16 | On-turn card | Shoot, then a press of Pass on the same screen with no wait | The Shoot succeeds, and the round history shows its round. While the Shoot is pending, its button is disabled, and Pass stays enabled. The Pass is refused: `C6 StaleScreen`, and the console sends no second message, in each mode. When the card shows the next screen before the result, the result area of the row of that player shows "Pass (card)" with `C6 StaleScreen`. Else the reaction of the card shows it (*Reactions*). |
| 17 | On-turn card | A press of the button of a waiting screen after the chain moved on | Allowed: the button sends no message. Before the click, the card shows only the waiting screen, with no overlay of a different turn, and its button is enabled. The card then shows the next screen, and the lag line shows the screens that are left (*On-turn card*). |
| 18 | On-turn card | A press of a bet control or of High or Low during the deadline lock | Nothing changes. The control is disabled, and its hint shows (*Disabled controls*). |
| 19 | On-turn card | A press of a quick step whose amount is above the max bet | Nothing changes. The step is disabled, and its hint shows. |
| 20 | Move DGS, Deposit | An amount above the wallet balance, typed or filled with a quick amount | Refused: `47 BalanceError`. No balance changes. |
| 21 | Move DGS, Deposit | An amount of 0 | Refused: `C7 ZeroAmount`. |
| 22 | Move DGS, Withdraw | An amount above the player balance, from a player with no seat | Refused: `1501 AboveBalance`. |
| 23 | Move DGS, Withdraw | A press of the muted Withdraw option and the muted submit button of a seated player, with any amount, also an amount above the player balance | Before the press, both controls show the hint "A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw." The press sends the Withdraw. Refused: `1500 SeatedWithdraw`. The table runs this check first. |
| 24 | Move DGS, Withdraw | An amount of 0 from a player with no seat | Refused: `C7 ZeroAmount`. |
| 25 | Move DGS amount field in each direction, blind field | A number with a leading "-", for example "-5" | Refused: `C2 NegativeAmount`. |
| 26 | Move DGS amount field in each direction, blind field | A text that is not a number: an empty text, "abc", "1,5", "1.2.3" or ".5" | Refused: `C1 NotAnAmount`. |
| 27 | Move DGS amount field in each direction, blind field | A number with more than 9 decimals, for example "0.0000000001" | Refused: `C3 TooManyDecimals`, with `<decimals>` 10. |
| 28 | Move DGS amount field in each direction, blind field | An amount above the largest `coins` value, for example "2000000000000000000000000000" | Refused: `C4 AmountTooLarge`. |
| 29 | Each action of a player wallet | An action from a player wallet whose TON balance is less than the TON of the message plus the wallet fee reserve | Refused: `C5 WalletTonLow`. |
| 30 | Open a table form | Deck count 0, or deck count 16 | Refused: `1000 DeckCount`. |
| 31 | Open a table form | Min players 1 | Refused: `1001 MinPlayers`. |
| 32 | Open a table form | Max seats 11, with min players 2 | Refused: `1002 MaxSeats`. |
| 33 | Open a table form | Min players more than max seats, for example 5 and 4 | Refused: `1003 MinAboveMax`. |
| 34 | Open a table form | Blind 0 | Refused: `1005 BlindZero`. |
| 35 | Open a table form | A turn time above 3600 s | Not possible: the form offers 4 turn times only. `1006 TurnTimeTooLong` never shows. |
| 36 | Open a table form | Two bad values, for example deck count 0 and min players 1 | Refused with the code of the first failed check of the lobby: `1000 DeckCount` (`contracts/lobby.md`, *Open a table*). |
| 37 | Open a table form | A press of a stepper button at the end of its range | Nothing changes. The button is disabled, and its hint shows. |
| 38 | Next cards control | A press of "Next cards…" on the page of a lobby table | Nothing changes. The button is disabled, and its hint shows. |
| 39 | Next cards control | Send with a rank that the shoe no longer holds | Refused: `1702 NotInShoe`. |
| 40 | Next cards control | A Hit card rank with adjacent gate ranks | Nothing changes. The Hit card select is disabled, and its hint shows. |
| 41 | Each action of a player wallet | An action to a table whose MAJOR.MINOR differs from the MAJOR.MINOR of the console | Refused: `-1 VersionMismatch`. |
| 42 | Open a table form | An open whose table sends no reply to the lobby before the expiry time of the open | No result arrives. After the expiry time, the result line shows `C8 OpenNoReply`, and the open button is enabled again. |
| 43 | Test keys panel | One click on "Clear keys" with readable keys | Nothing is cleared. The panel shows the confirmation, and the focus is on "Cancel" (*Wallets*). |
| 44 | On-turn card | Shoot, and the turn moves to the next player before the result | Allowed. The card of the next player shows Pass and Shoot enabled and no reaction. The result area of the row of the first player shows "Shoot (card)" with its result (*Reactions*). |
| 45 | Each action of a player wallet | An action with test keys that the console cannot read, in testnet mode | Nothing is sent. The control is disabled, and its hint shows (*Disabled controls*). |
| 46 | Player row | In testnet mode, Join of a player whose seat a predicted Timeout removed, before the chain confirms the Timeout | Nothing is sent. The seat button shows Join, it is disabled, and its hint names the Timeout of that player. `1200 AlreadySeated` never shows. |
| 47 | Player row | In testnet mode, Leave of the player of a predicted turn, before the chain confirms the turn pass | Nothing is sent. The seat button is disabled, and its hint names the predicted message. |
| 48 | Player row | In testnet mode, Join of a bench player at a full table, after a predicted seat removal and before the chain confirms it | Nothing is sent. The seat button is disabled, and its hint names the predicted message. `1202 TableFull` never shows. |
| 49 | Move DGS, Withdraw | In testnet mode, Withdraw of a player whose seat a predicted Timeout removed, before the chain confirms the Timeout | Nothing is sent. The button "Withdraw" of the row and the Withdraw option of the popover are disabled, and their hint names the Timeout. `1500 SeatedWithdraw` never shows. |

### Exceptions to full automation

Serves principle 8.

Each acceptance criterion for simulated mode runs with no human step. It is an automated browser test, a test of the chain connection or a search.

The one exception in simulated mode is the visual layout and the look of the pages (*Page layout*, *Visual style*). A human checks them, because a test cannot judge whether a layout reads well. The rules of *Status bar* are not a part of this exception. An automated browser test checks them.

A game on TON testnet needs testnet TON and a deployed backend. The operator must send TON to the wallets of the console one time, and to the maintainer wallet of the backend. So this check cannot run with no human step. The full-stack test of *Acceptance criteria* and the smoke check of the local demo need no human step. They run the testnet chain connection against a local backend and a sandbox chain. They do not replace the game on TON testnet.

## Acceptance criteria

- [ ] One page of the console shows at least two player rows and the status bar. Each row has the balance readout "TON <n> · Wallet <n> DGS → Table <n> DGS" as plain text, the Move DGS buttons "Deposit" and "Withdraw" in one button group, and one seat button. No row has a Shoot or a Pass button. The seat button shows Join on the row of a bench player and Leave on the row of a seated player. Each seat button has the same width of 80 px and the same horizontal place in each row. The button "Withdraw" opens the Move DGS popover in Withdraw. The popover has the direction toggle with Deposit and Withdraw, as radios. (intent 1)
- [ ] In each mode, the page has no control that sends a Timeout or another message of the maintainer. A search of the page components of `apps/web` finds no build of a Timeout message. The search finds it only in the simulated maintainer of the chain connection. (intent 1)
- [ ] `apps/web/package.json` declares Vite, React, TypeScript, Tailwind CSS 4 and Jotai. `apps/web/components.json` exists for shadcn/ui. `bun install` and the build of `apps/web` succeed at the root. (MM1)
- [ ] With the network blocked, the console in simulated mode plays a full game: two players deposit, join, shoot and pass, and one player leaves and withdraws. (intent 2)
- [ ] A search of `apps/web` finds the `@ton/sandbox` import and each testnet import only in the chain connection module. (intent 3)
- [ ] An automated browser test in simulated mode opens a table through the lobby. The first entry of the table list of the lobby page is the test table, with the label "Test table". The lobby table follows it. (intent 4)
- [ ] A bun test of the chain connection of simulated mode opens two tables through GameLobby and sends one open that the lobby refuses. The lobby table list holds the two tables in the order of their table index, and each address equals `get_table_address(index)` of GameLobby. The open result of each successful open is the event `TableOpened` with its `queryId`. (intent 2)
- [ ] An automated browser test in simulated mode opens a table through the lobby. On the page of that lobby table, the button "Next cards…" is disabled, and its hint tells the tester that the table runs the production build, which has no next-card queue. (intent 4)
- [ ] An automated browser test in simulated mode, on the test table, uses each preset of the next cards control: Inside, Post, Equal and Adjacent. For each preset, the test presses Send, and the next round deals the ranks of the preset. With Adjacent, the round deals the 2 gate cards and no hit card, and the chain connection records a `SetNextCards` with 2 cards. (intent 4)
- [ ] For each preset, the Result line shows the outcome of `gameplay/round.md` for those ranks. Inside shows win 1×. Post shows lose 2×. Equal shows the High and Low results. Adjacent shows no move. (intent 4)
- [ ] The same test presses Clear after a Send. The chain connection records a `SetNextCards` with an empty list, and the table accepts it. The queue status line shows the state empty, and the button "Next cards…" shows no mark. (intent 4)
- [ ] An automated browser test in simulated mode, on the test table with 1 deck, sets the ranks 6, 6 and 6. The console sends 3 different card values, and the table accepts the message. A round then removes card value 5 (the 6 of suit 0) from the shoe. After that, the console sends no card value 5 for the rank 6. (intent 4)
- [ ] An automated browser test in simulated mode, on the test table, sets a queue. The button "Next cards…" shows a mark, and the queue status line shows the state set with the number of cards. After the rounds draw all queued cards, the line shows the state empty. (intent 4)
- [ ] An automated browser test in simulated mode, on the test table with 2 seated players and a waiting turn, uses the popover of the next cards control, not the test handle. For each preset Inside, Post and Equal, the Result line shows "this turn: random" and the next round with the outcome of the preset. The test presses Send. The chain connection records a `SetNextCards` with 4 cards, and the last 3 cards have the ranks of the preset. The player on turn then shoots. The hit card of that turn is the first card of the list, and the next round deals the ranks of the preset. (intent 4)
- [ ] The same test sends the Post preset during a waiting turn and lets the player on turn pass. Before the Pass, the chain connection records a `SetNextCards` with the 3 cards of the preset. The next round deals the ranks of the preset. The test does this again with a Timeout in place of the Pass, and again with 3 seated players and a Leave of the player on turn. (intent 4)
- [ ] An automated browser test in simulated mode, on the test table before the first Join, presses Send with the Inside preset. The chain connection records a `SetNextCards` with 3 cards, and the Result line has no "this turn" part. (intent 4)
- [ ] An automated browser test with a fake browser clock starts a turn in simulated mode. 3 s before the turn deadline, the bet controls are enabled. 2 s before the turn deadline, the bet controls and the High or Low choice are disabled, and Pass and Shoot are enabled. (intent 1)
- [ ] An automated browser test in simulated mode, on the test table, sets adjacent gate ranks with the next cards control. The on-turn card shows the button "No move, next round" and no bet control, no Pass, no Shoot and no countdown. Its header shows "<name> · round <id> · no move". While the card waits, the row of the player on turn shows "on turn · <s> s left", and no other row shows a turn label. The Next step line shows "<player>'s turn runs · <s> s left. Click "No move, next round" to go to it." with the player on turn on the chain. The card shows no name, no countdown and no Timeout state of that player. The card stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. (intents 4, 10 and 11)
- [ ] An automated browser test in simulated mode lets a turn expire. Before the Timeout succeeds, a dim overlay covers the on-turn card and shows no button. After the Timeout succeeds, the overlay shows the text "<name> has timed out" with the player name, and the button "Timed out, next round". The overlay shows no name of a different player. The card stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. (intents 2 and 10)
- [ ] At the second Timeout in a row for the same player, the overlay also tells the tester that the player leaves the seat. (intent 2)
- [ ] An automated browser test in simulated mode, on the test table, uses a bench player whose player balance is less than one blind. The test presses Join on the row of that player. The row shows `1203 JoinBelowBlind`. The seated players, the seat ring and the bench players stay unchanged. After a deposit of one blind, a press of Join seats the player. (intent 1, `gameplay/table-flow.md` intent 8)
- [ ] An automated browser test in simulated mode runs on the test table with 3 seated players. The test uses the next cards control, and a Shoot of player C ends with a player balance less than one blind. At the next turn of C, the table skips the turn. The round history shows a skip entry with the name of C, and the row of C shows the skip mark. The skip mark tells the tester that C must deposit before the next turn of C. (intent 7, `gameplay/table-flow.md` intent 6)
- [ ] The same test makes no deposit for C. At the next turn of C, the table removes the seat of C. The on-turn card shows the removal screen. The screen shows the header "C · seat removed", the text "C lost the seat", the reason line and the button "Seat removed, next round". The screen shows no name of a different player. The round history shows a seat removal entry for C. The screen stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. (intents 7 and 10, `gameplay/table-flow.md` intent 6)
- [ ] A second run of the same test deposits one blind for C after the skip. At the next turn of C, the table charges the pot blind, the round starts, and the skip mark is removed. No removal screen shows. (intent 7, `gameplay/table-flow.md` intent 6)
- [ ] An automated browser test with a fake browser clock in simulated mode leaves the removal screen with no click. The test moves the fake clock past the turn deadline of the next player, and the Timeout of that turn succeeds. The card still shows the removal screen, with the lag line "Chain is at round <N>, 1 screen left". Between the turn deadline and the Timeout, no Timeout overlay covers the removal screen, and the Next step line starts with "⚠ <player>'s turn is expired.". A click of "Skip to now" drops both screens and sends no message. (intents 7 and 10)
- [ ] A test of the chain connection of simulated mode puts the filler first in the queue copy during a waiting turn. It then sends a Pass of the player on turn, and the table refuses it. For example, the Pass carries less TON than its minimum TON. The chain connection records a `SetNextCards` without the filler, the refused Pass, then a `SetNextCards` with the earlier list, filler first. After it, the queue copy equals that list, and its first card has the filler mark. (intent 4)
- [ ] With the maintainer state too low and an expired turn, the overlay shows no button. (intent 6)
- [ ] An automated browser test with a fake browser clock in simulated mode, on the test table with 3 seated players, sets adjacent gate ranks with the next cards control. The adjacent-gates card waits, and the test does not click it. The test moves the fake clock past the turn deadline of the next player, and the Timeout of that turn succeeds. Between the turn deadline and the Timeout, no Timeout overlay covers the adjacent-gates card, and the Next step line starts with "⚠ <player>'s turn is expired.". After the Timeout, the card still shows the adjacent-gates card, with the lag line "Chain is at round <N>, 1 screen left" at its top. `<N>` is the round id of the current round on the chain. While the next turn waits, the Next step line names 1 more screen and "Skip to now". The test clicks "Skip to now". The click sends no message. The card then shows the turn of the player on turn on the chain, and no lag line. (intents 1 and 10)
- [ ] An automated browser test at a page size of 1280 × 720 gives the status bar its longest values: a last Timeout with a round id of 4 digits, a Timeout count of 3 digits and a maintainer balance of 4 digits and 3 decimals. On the lobby page and on the page of the test table, each item of the status bar is in the same row. On each page, the test scrolls each control into view at the bottom of the viewport. No part of the control is under the status bar. (intent 1)
- [ ] An automated browser test in simulated mode, on the test table, sets equal gate ranks with the next cards control. At the start of the turn, the High or Low choice has a value, and Shoot is enabled. The selected side is the side with more cards in the shoe copy, or High when the counts are equal. With a pot of 10 blinds and a player balance of 6 blinds, the max bet is 2 blinds. Each quick step above 2 blinds is disabled. (intent 1)
- [ ] A test of the chain connection of simulated mode uses a fake clock and a fake timer. The test moves the fake clock forward 1 s at a time. After each tick, the chain time equals the fake clock plus the time offset. (intent 2)
- [ ] The same test then moves the fake clock back 10 s. After the next tick, the chain time is unchanged. (intent 2)
- [ ] An automated browser test with a fake browser clock starts a turn in simulated mode. No player acts. One second before the turn deadline, the simulated maintainer sent no Timeout. (intent 2)
- [ ] The same test moves the fake clock to the turn deadline. Within two ticks, the simulated maintainer sends a Timeout with the current round id, and the Timeout succeeds. The turn moves to the next player. The last-Timeout value of the status bar shows "confirmed" with that round id. (intent 2, principle 9)
- [ ] An automated browser test in simulated mode moves the chain time past the turn deadline with the chain time control. The chain connection records no message from the control. The simulated maintainer then sends a Timeout with the current round id, and the Timeout succeeds. The turn moves to the next player. The last-Timeout value of the status bar shows "confirmed" with that round id. (intent 4)
- [ ] A test of the chain connection with a fake clock moves the chain time forward 60 s with the chain time control. After each later tick, the chain time equals the fake clock plus 60 s. (intent 4)
- [ ] In testnet mode, the console shows no next-cards control and no chain-time control, and the table list holds no test table. (intent 4)
- [ ] In simulated mode, each player wallet holds TON and DGS after the simulated chain starts. A press of "+10 TON" raises the TON balance of that wallet. A press of "+100 DGS" raises its DGS balance by 100. In testnet mode, the lobby page shows no faucet buttons. (intent 5)
- [ ] In testnet mode, the status bar shows the current-turn value from the turn deadline. After the backend sends a Timeout, the last-Timeout value shows "sent" with its round id, from the maintainer field of the state message. (intent 3)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock stops the console messages. The test moves the fake clock forward 9 s, and the status bar shows the earlier maintainer state. The test moves the fake clock forward 1 s more, and the status bar shows the maintainer state "lost contact". (intent 6)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock pauses the console channel (idle page) and moves the fake clock forward 60 s. The status bar shows no maintainer state "lost contact". The test changes the channel to active. It moves the fake clock forward 9 s, and the status bar shows no "lost contact". It moves the fake clock forward 1 s more with no console message, and the status bar shows the maintainer state "lost contact". (intent 6, intent 12)
- [ ] An automated browser test in testnet mode with a fake backend sends console messages with a lobby table list of 2 tables, a maintainer balance and the data of the 5 player wallets. The table list shows the 2 tables. The player wallet rows show the TON balance and the DGS balance of each wallet. The status bar shows the maintainer status of the console message. The test uses no network. (intents 3 and 6)
- [ ] An automated browser test in testnet mode with a fake backend sends a console message with the seqno 7 for one player wallet. The test presses Join and then Leave for that player before the next console message. The fake backend receives 2 signed BOCs, with the seqnos 7 and 8. (intent 3)
- [ ] An automated browser test in testnet mode with a fake backend sends a state message whose maintainer field holds the state Timeout failing with exit code 1100. The status bar of that table page shows "Timeout failing" and 1100. The status bar of the lobby page shows the state of the console message. (intent 6)
- [ ] An automated browser test in testnet mode with a fake backend reads the player wallet addresses, reloads the page and reads them again. The addresses are the same. After a clear of the keys, `localStorage` holds no key, and the addresses are new. The lobby page shows the warning. (intent 1)
- [ ] An automated browser test in simulated mode plays a full game. After it, `localStorage` holds no key. (intent 1)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the words `localStorage` and `TON Connect`. A test checks this with a text search, with no human step (principles 7 and 8). (intent 1)
- [ ] An automated browser test in testnet mode with a fake backend presses Join. The fake backend receives one signed BOC, and the console sends nothing to a different address. (intent 3)
- [ ] A test of the chain connection of simulated mode doubles the gas prices of the config of the simulated chain. The minimum TON that the chain connection computes for each message rises, and the table accepts each message with that minimum TON. (intent 2)
- [ ] An automated browser test in simulated mode sets the start funding of the maintainer wallet below the Timeout reserve. The test lets a turn expire. Two ticks after the turn deadline, the simulated maintainer sent no Timeout, the turn is still expired, and the status bar shows the state "too low". After one press of "Faucet +10 TON", the simulated maintainer sends a Timeout with the current round id, and the Timeout succeeds. The lobby page and the table page each show the address, the TON balance, the Timeout count and the state of the maintainer. (intent 6)
- [ ] A session test plays the console as a person does. It runs in simulated mode with a fake browser clock, on the test table with a turn time of 30 s. 3 players deposit, join and play at least 10 rounds. The test acts only through the controls of the page. It reads the state through the test handle, but it writes nothing through the test handle. After each action, the test moves the fake clock forward 3 s. In the middle of the game, during a waiting turn, the test sends a preset with the next cards control, and the next round deals the ranks of the preset. One player withdraws during the game. After each round, the test checks these conditions (intent 1):
  - The sum of the player balances plus the pot equals the deposits less the withdrawals.
  - Each item of the status bar is in the same row.
  - The page has no uncaught error and no console error.

  The session test also does steps in the wrong order, as a person does:
  - One player presses Join before its first deposit. The row shows `1203 JoinBelowBlind`, and the seated players stay unchanged. The player then deposits and joins.
  - One player loses money until its player balance is less than one blind, and the table skips its turn. The player then deposits, and the next turn of that player starts a round.
  - Later, the same player loses money again and makes no deposit. The table skips the turn, then removes the seat at the next turn.
  - One turn expires with no action, and the simulated maintainer sends the Timeout.
  - The test sends the Adjacent preset with the next cards control.

  After each table event that changes a seat or a turn, the test checks that the page shows a trace of the event to the tester (intent 7):
  - A skip: a skip entry in the round history and the skip mark on the row.
  - A seat removal at a turn start: the removal screen and a seat removal entry in the round history.
  - A Timeout: the "Timed out" overlay and the Timeout entry in the round history.
  - A round with adjacent gates: the adjacent-gates card and its entry in the round history.

  The test clicks the button of each waiting screen.

- [ ] Each misuse test below runs in simulated mode as an automated browser test. For each case, it checks the reaction in the place that *Reactions* sets: the code and its name, the why line with the values of the case in each value slot, and the fix line with those values. For a refusal, it also checks that the state of the table is unchanged. For a console refusal, it checks that the chain connection records no message. For an allowed case, it checks the visible result of *Misuse cases*. (intent 8, MM2)
- [ ] A misuse test of the player row covers cases 1, 2, 3 and 5 of *Misuse cases*. Case 1 runs with a player balance of one blind less 1 smallest unit of DGS, and again with no balance. The why line shows that balance and the blind, and the fix line shows the missing amount. For case 2, the row of a bench player has a seat button with Join and no Leave. After the result of a Join, the same button shows Leave, and the row has no Join. The button keeps its place and its width. Case 3 runs on a lobby table that the test opens with max seats 2. Case 5 runs once before and once after the turn deadline. For the run after the turn deadline, the start funding of the maintainer wallet is below the Timeout reserve, so that no Timeout comes. (intent 8)
- [ ] A misuse test in testnet mode with a fake backend covers cases 4, 6 and 7. For case 4, the test presses Leave on the row of a seated player. For cases 6 and 7, the test presses Shoot of the on-turn card. The fake relay returns a hash. The next state message moves the turn or removes the seat, as the case sets, and holds a refused transaction with that hash and the exit code of the case. For case 4, the row shows `1201 NotSeated`. For case 6, the why line names the player on turn and the player of the action. For case 7, the why line shows the number of seated players and the min players. The reactions of cases 6 and 7 show in the place that *Reactions* sets for a card action. (intent 8)
- [ ] A misuse test of the on-turn card covers cases 8 to 12, with a pot and a player balance that the test sets with the next cards control and deposits. For each case, the why line shows the bet, and the blind, the pot or the loss and the balance. The fix line shows the blind for cases 8 and 9 and the max bet for cases 10 to 12. (intent 8)
- [ ] A misuse test of the on-turn card covers cases 13 and 14 with equal gate ranks. For case 13, Shoot is enabled at the start of the turn, and the table accepts the Shoot. For case 14, on equal kings with High, the tile of the win shows a chance of 0, the table accepts the Shoot, and the round history shows a loss. (intent 8)
- [ ] A misuse test with a fake browser clock covers cases 15 and 18. The start funding of the maintainer wallet is below the Timeout reserve, so that no Timeout comes. In the last 2 s before the turn deadline, the bet controls and the High or Low choice are disabled, and their hint shows. After the turn deadline and before the Timeout, a press of Shoot and a press of Pass each show `1302 TurnExpired`, with the turn deadline and the chain time in the why line. (intent 8)
- [ ] A misuse test covers case 16. The test presses Shoot of the on-turn card and then Pass, with no wait. The chain connection records one Shoot and no Pass. The round history shows the round of the Shoot. The reaction of the Pass shows `C6 StaleScreen`, not "ok" of the Shoot, in the place that *Reactions* sets for the shown screen. Its why line holds the round id of the old screen and the current round id. A second run in testnet mode with a fake backend does the same steps, and the fake backend receives one signed BOC. (intents 8 and 10)
- [ ] A misuse test covers case 17. It leaves an adjacent-gates card with no click until the Timeout of the next turn succeeds. Before the click, no Timeout overlay covers the adjacent-gates card, and its button is enabled. A click of "No move, next round" sends no message, and the card shows the "Timed out" overlay of that turn. (intents 8 and 10)
- [ ] A misuse test of the Move DGS popover covers cases 20 to 24. For case 20, the why line shows the wallet balance and the amount. Case 20 runs once with a typed amount and once with an amount from a quick amount. For cases 21 and 24, the reaction shows `C7 ZeroAmount`, the chain connection records no message, and each balance stays unchanged. For case 23, the player is seated. The test opens the popover with the button "Withdraw" of the row. The Withdraw option and the submit button in Withdraw show muted text and a dashed outline, and they have no `aria-disabled`. Each one shows the hint "A seated player cannot withdraw. Press Leave first. Press to see the table refuse it: 1500 SeatedWithdraw." on the pointer and on the keyboard focus. The test presses the submit button with an amount above the player balance. The chain connection records one Withdraw message, and the reaction shows `1500 SeatedWithdraw`. (intent 8)
- [ ] A misuse test covers cases 25 to 28 in the amount field of the Move DGS popover, in each direction, and in the blind field. For each text of the cases, the reaction shows the code of the case and the text in the why line. The chain connection records no message. (intent 8)
- [ ] A misuse test covers case 29. It sets the start funding of one player wallet to 0.05 TON. A press of Join on the row of that player shows `C5 WalletTonLow`, with 0.05 TON and the TON that a Join needs in the why line. After one press of "+10 TON" for that player and a deposit of one blind, a press of Join seats the player. (intent 8)
- [ ] A misuse test of the Open a table form covers cases 30 to 37. For each refused case, the result line of the form shows the reaction with the values of the form, and the open log shows the same code and name. The table list gets no new entry. For case 35, the turn time select offers only 5 s, 15 s, 30 s and 60 s. For case 37, each stepper button at the end of its range is disabled, and its hint shows. (intent 8)
- [ ] A misuse test of the next cards control covers cases 38 to 40. For case 39, the test table has 1 deck, and the rounds draw each card of rank 6 before the test presses Send with a rank 6. The message result shows `1702 NotInShoe` with the rank 6. (intent 8)
- [ ] A misuse test covers case 41. The test starts the simulated chain with a test table whose MINOR is one above the MINOR of the console. A press of Join on a player row of that table shows `-1 VersionMismatch`, with both versions in the why line. The chain connection records no message, and the seats stay unchanged. (intent 8)
- [ ] A misuse test covers case 42. Through the test handle, the test stops each message of an open after the deploy message of the lobby. While the expiry time of the open has not passed, the open button is disabled, and its hint shows the expiry time. Then the chain time control moves the chain time past the expiry time. The result line of the form shows `C8 OpenNoReply`, with the expiry time in the why line, and the open log shows the same code and name. The open button is enabled. (intent 8)
- [ ] A misuse test reads the hint of each control of *Disabled controls* while it is disabled. Each hint shows its text, with the current values in its value slots. The test also moves the keyboard focus to each disabled control, and the hint shows. (intents 8 and 12)
- [ ] A bun test reads the codes of the table of *Error texts* from this spec and the codes that the misuse tests check. It fails when a code of the table has no misuse test that shows it. (intent 8)
- [ ] A full-stack test runs three parts on the local machine: the console in testnet mode, the backend of `apps/backend`, and the contracts of the Acton build on a `@ton/sandbox` chain. An adapter in front of the sandbox chain answers as toncenter. The test opens a table through the Open a table form, seats players and plays rounds. Then it lets one turn expire. The status bar shows the last Timeout as "sent" and then as "confirmed", and the turn moves to the next player. CI runs this test. The sandbox chain uses a fixed random seed, so the results repeat (principle 5). The test can use the real clock. (intent 3)
- [ ] The same full-stack test checks that the round history of the table page shows an entry for each round that it plays, and that one action that the table refuses shows the reaction of its exit code in place of "ok". (intents 3, 7 and 8)
- [ ] A CI smoke check runs `bun run demo:local` after `bun install`, in a checkout with no output of the Acton build. The command runs `acton build`. The check reads the printed URL, opens it, and sends a Deposit for one player with the Move DGS popover. The reaction shows "ok". Then the check sends SIGINT. The command exits, and no process listens on the ports of the three parts. (intent 9)
- [ ] In the local demo, on a new browser profile, the lobby page shows a TON balance above 0 for each of the 5 player wallets. It shows a DGS balance above 0 for each of them too. After a clear of the keys, the wallet addresses are the addresses of the fixed test keys again. The status bar names the chain "local sandbox". (intent 9)
- [ ] The full-stack test and the local demo run at the same time on one machine, and both start. (intent 9)
- [ ] A search of the console build for TON testnet finds no fixed test key. (intent 9)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock opens the console. Before the first console message, the status bar shows the maintainer state "connecting" with no mark ⚠. The open button is disabled, and its hint shows "Connecting to the backend. The first console message enables this control." With no console message, 10 s after the open of the console channel, the status bar shows the maintainer state "lost contact". (intent 6)
- [ ] An automated browser test in testnet mode with a fake backend covers each row of the testnet codes of *Error texts*. The fake relay refuses a Join with a reason: the row shows `R1 RelayRefused` with that reason in the why line. The fake backend does not answer the relay: the row shows `R2 BackendUnreachable`. The hello message of the table WebSocket gives a backend version with a different MAJOR.MINOR: the row shows `-1 BackendVersionMismatch` with both versions in the why line. The chain connection records no message. Each reaction shows the code and its name, the why line and the fix line. (intent 8)
- [ ] An automated browser test in testnet mode with a fake backend sends an open result `TableDeployBounced` with a null exit code. The result line of the form shows ⚠ `TableDeployBounced` with no code and no `TableOpenRefused`, and the why line and the fix line of *Open a table form*. The open log shows `TableDeployBounced` with no code. (intent 8)
- [ ] An automated browser test in testnet mode with a fake backend presses Join. The fake relay returns a hash. The next state message holds a refused transaction with that hash and the exit code 1203. The result area of the row shows the reaction of `1203 JoinBelowBlind` in place of "ok". (intent 8)
- [ ] An automated browser test in testnet mode with a fake backend sends a Deposit with the Move DGS popover, with an amount above the wallet balance. The fake relay returns a hash, and the next state message holds a refused transaction with that hash and the exit code 47. The Move DGS popover shows `47 BalanceError` with its why line and its fix line, and no `R3 MessageExpired` follows. (intent 8)
- [ ] An automated browser test in testnet mode with a fake backend sends state messages whose recent events hold a round, a skip and a seat removal. The round history shows one entry for each of them. (intent 7)
- [ ] An automated browser test in each mode presses Join. Until the result of the Join, the Join button shows a spinner, it is disabled, and its hint shows. After the result, the button is enabled. The test presses the open button. Until the reply of the lobby, the open button shows a spinner. The open log shows the open as a row with a spinner. (intent 8)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock presses Join. The fake relay returns a hash. Until a state message holds an event with that hash, the Join button shows a spinner. Then the reaction shows "ok", and the button is enabled. The test presses Leave, and the fake backend sends no event and no refused transaction with its hash. 69 s after the signing, the Leave button still shows the spinner. 70 s after the signing, the reaction shows `R3 MessageExpired` with the expiry time in the why line, and the Leave button is enabled. (intent 8)
- [ ] A test of the testnet keys computes the address of each test player wallet as wallet v5r1 with global id −3, workchain 0 and subwallet 0. (intent 1)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock closes the WebSocket of a table with 4001. The table page shows `R4 TableReadFailed` with its why line and its fix line. 10 s later, the console connects again. When the fake backend then sends a state message, the reaction clears. (intent 8)
- [ ] An automated browser test with a fake browser clock in simulated mode, on the test table with 2 seated players, sets adjacent gate ranks for the turn of Alice. It uses the next cards control. The start funding of the maintainer wallet is below the Timeout reserve, so that no Timeout comes. The adjacent-gates card of Alice waits, and the test does not click it. Then the test checks these conditions (intents 10 and 11):
  - The row of Bob shows "on turn · <s> s left". The row of Alice shows no turn label.
  - The Next step line shows "Bob's turn runs · <s> s left. Click "No move, next round" to go to it.".
  - The on-turn card shows the name of Alice, her gate cards and the button. The card shows no text with "Bob", no countdown and no Timeout overlay.

  At 10 s before the turn deadline of Bob, the Next step line starts with ⚠. At 11 s, it does not. The test moves the fake clock past the turn deadline of Bob. Then:
  - The row of Bob shows "on turn · ⚠ turn expired".
  - The Next step line starts with "⚠ Bob's turn is expired.", asks for "Faucet +10 TON" and ends with the click of "No move, next round".
  - The on-turn card still shows only the adjacent-gates card of Alice. No Timeout overlay covers it, and its button is enabled.

  The test clicks "No move, next round". The card then shows the turn screen of Bob with the "stuck" overlay.
- [ ] The same test without the low maintainer funding lets the Timeout of Bob succeed while the card of Alice waits. The card of Alice shows no "has timed out" text. After the click of "No move, next round", the card shows the "Timed out" overlay of Bob. (intent 10)
- [ ] An automated browser test with a fake browser clock runs in simulated mode, on the test table with 2 seated players and a turn time of 30 s. It sets adjacent gate ranks for the turn of Alice. The test reads the Next step line, clicks "No move, next round" and presses Shoot on the turn screen of Bob. The fake clock moves 3 s at each step. The Shoot of Bob succeeds before his turn deadline. (intent 11, MM3)
- [ ] An automated browser test in simulated mode, on the test table, lets the turn of Alice time out and does not click "Timed out, next round". While the overlay of Alice waits, the row of Bob shows his turn label, and the Next step line shows "Bob's turn runs · <s> s left. Click "Timed out, next round" to go to it.". The overlay shows no name and no countdown of Bob. (intent 10)
- [ ] An automated browser test with a fake browser clock in simulated mode leaves two waiting screens with no click while a turn waits. The Next step line shows "1 more screen waits before it" and names "Skip to now". (intent 11)
- [ ] An automated browser test in simulated mode with a waiting turn and no waiting screen: exactly one row, the row of the player on turn, shows the turn label. Its value equals the time readout of the turn screen. After a Shoot, the label moves to the row of the next player on turn. (intents 11 and 12)
- [ ] A unit test of the Next step line gives a waiting screen and an expired turn on the chain. The line starts with "⚠ <player>'s turn is expired." and ends with the click of the waiting screen, not with "Wait for the Timeout". Each other test of the unit covers one rule of the line, also in testnet mode with the states too low and Timeout failing. No testnet text holds "Faucet". (intents 10 and 12)
- [ ] An automated browser test in simulated mode presses Shoot on the on-turn card and makes the turn move to the next player before the result, through the test handle. The card of the next player shows Pass and Shoot enabled and no reaction. The result area of the row of the first player shows "Shoot (card)" with its result. (intent 10, misuse case 44)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock sends an open that gets no lobby transaction. 10 s after the expiry time of its message, the result line of the form shows `R3 MessageExpired`, and the open button is enabled. (intent 12)
- [ ] A test of the chain connection of testnet mode with a fake relay that never answers sends a Join. After 10 s, the Join returns `R2 BackendUnreachable`. A send of a different player that waits behind it then goes to the relay. (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend closes the table channel. The status bar shows "⚠ table offline · last update <time>", the Next step line shows the drop, and each countdown shows "≤ <s> s left". Pass and Shoot stay enabled. The readouts of the on-turn card, the row balances and the Timeout values of the status bar show in the muted color. A second run closes the channel while an adjacent-gates card waits: the Next step line shows the drop text, then the rule 1 text with "≤ <s> s left". After the next state message, the status bar shows "table live", the muted color goes, and the Next step line shows its earlier rule. (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend holds back the first console message and the first state message. The lobby heading shows "reading the chain…", each wallet balance shows "—", and the State column of each table entry shows "reading…", not "not ready". The TON value and the wallet balance of the balance readout of a player row, the balance line "In wallet: —" of the Move DGS popover in Deposit, the opener select of the Open a table form and the Wallet readout of the on-turn card show "—" too. A table page opened by its URL shows "Reading table <address>…", not "not ready" and not that the chain has no table. After a console message with an empty table list, the lobby shows "No table on the chain. Open one with the form below.". (intent 12)
- [ ] An automated browser test loads the page with the script blocked and finds the start view text. A second test makes the start of the simulated chain fail through the test handle. The page shows "⚠ The simulated chain did not start." with the error name and the button "Reload". (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend covers misuse cases 43 and 45. One click on "Clear keys" leaves the 5 keys in `localStorage`, shows the confirmation and moves the focus to "Cancel". Esc shows the normal row. "Clear the keys" removes the keys. With unreadable stored keys, the open button is disabled, and its hint shows. (intents 1 and 8)
- [ ] An automated browser test reads the accessibility tree of a table page. Each reaction area and the Next step line have `aria-live="polite"`. Each turn countdown value has `role="timer"`. (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend sends state messages whose recent events hold a round of a player with no player name. At 1280 × 800, the round history shows the short address, and the Outcome column of that entry is in view. (intent 7)
- [ ] An automated browser test in testnet mode opens the Open a table form. The turn time choice 5 s has the hint of *Open a table form*. (intent 11)
- [ ] An automated browser test in testnet mode with a fake backend sends a state message in which a seated player has a key that is not in this browser. The seated players hold a row with the short address of that player, its player balance and no action. When that player is on turn, its row shows the turn label, the on-turn card shows the player balance of the state message, not 0, and the Next step line, the seat ring and the card header show the short address. Shoot and Pass of the card are disabled, and their hint names the short address. (intents 10, 11 and 12)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock presses Shoot on the card of Alice. Before the result, a Timeout message moves the turn to Bob, and the test presses Pass on the card of Bob. The result area of the row of Alice still shows "Shoot (card)" with "sending", then its result. The reaction of the Pass of Bob does not replace it. (intent 10)
- [ ] A test of the chain connection of testnet mode has a pending card Shoot of round 5 at table A. A card Pass of round 5 at table B goes to the relay. A second card Pass of round 5 at table A gets `C6 StaleScreen`. (intent 10)
- [ ] An automated browser test in testnet mode with a fake backend closes the console channel. The status bar of the lobby page and of the table page shows "⚠ backend offline · last update <time>". The table list, the wallet balances and the maintainer balance show in the muted color. After the next console message, the status bar shows "backend live", and the muted color goes. At a page width of 1280 px, the status bar with both channel items offline is one line high. Each channel item shortens from its end to fit, its hint shows the full text, and its first words stay in view. (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend and a fake page clock checks the activity reports. File: `apps/web/e2e/testnet-idle.e2e.ts`. Command: `cd apps/web && bunx playwright test e2e/testnet-idle.e2e.ts`. Each step passes or fails on the messages that the fake backend gets and on the status bar text. (intent 12, `architecture.md` intent 13)
  1. The test hides the tab. The fake backend gets one idle report on each channel. The status bar shows "table paused (tab idle) · last update <time>" and "backend paused (tab idle) · last update <time>". The values of both channels show in the muted color.
  2. The test shows the tab and moves the pointer. The fake backend gets one active report on each channel. The paused items stay until the next state message and the next console message. Then the bar shows "table live" and "backend live", and the muted color goes.
  3. The page gets no input for 5 minutes of page time. The fake backend gets one idle report on each channel.
  4. The test presses a key. The fake backend gets one active report on each channel.
  5. The fake backend closes and opens each channel again. After each open, the fake backend gets one activity report with the current state, and on the console channel it comes after the hello.
- [ ] An automated browser test in simulated mode sets the fields of the Open a table form, presses the open button, opens a table page and comes back to the lobby page. The fields show the values that the test set. The result line names the deck count, the min players, the max seats, the blind and the turn time of the sent open. (intent 12)
- [ ] An automated browser test in simulated mode, on the test table with a blind of 1 DGS, presses the button "Deposit" of a bench player. The Move DGS popover opens with Deposit selected, and the balance line shows "In wallet: <n> DGS" with the wallet balance. After a press of the Withdraw option, the balance line shows "In table: <n> DGS" with the player balance, and the popover stays open. Max fills the exact amount of the balance line. "1 blind (1.00)" fills 1.00 and "5 blinds (5.00)" fills 5.00. The test closes the popover and presses the button "Withdraw" of the row. The popover opens with Withdraw selected. With 10 in the amount field, the submit button shows "Deposit 10 DGS" in Deposit and "Withdraw 10 DGS" in Withdraw. After the press of "Deposit 10 DGS", the submit button shows a spinner and "Confirming…" until the result. Then the reaction shows "ok · Table <before> → <after> DGS", with `<after>` 10 above `<before>`. The balance readout of the row shows the new wallet balance and the new player balance. (intents 1 and 8)
- [ ] The same test presses Join for a bench player whose player balance is less than one blind. The reaction of `1203 JoinBelowBlind` has the button "Deposit <short> DGS". A press opens the Move DGS popover of that row in Deposit, with `<short>` in the amount field, and the chain connection records no message. (intent 8)
- [ ] An automated browser test in simulated mode, on the test table, reads the TON balance of each player wallet through the test handle. The balance readout of each player row starts with "TON <n> · ", and `<n>` is that balance with 2 decimals, rounded down. After a Join of one player, the TON value of that row equals the new TON balance that the test handle reads. The value has no mark ⚠ and no hint. (intent 1)
- [ ] An automated browser test in simulated mode, on the test table, seats 3 players and plays 3 turns. After each turn, each seat of the seat ring keeps its place, and the first player in the seat order is at the top. Only the avatar of the player on turn has the outline ring. After a Join of a fourth player, the ring shows 4 seats in the seat order, with the first player at the top. The caption has no turn mark, and the ring has the accessible name "Seats in seat order". (intent 1)
- [ ] A test of the chain connection of simulated mode uses a fake clock, a fake timer and a block interval of 400 ms. The test sends a Pass of the player on turn and moves the fake clock 400 ms at a time. The external message runs in the first block after the send. Each internal message and each bounce of the trace runs one block after the transaction that created it. Each transaction has the chain time of its block as its block time. The Pass gets its result at the block after the block of its last transaction, not before. (intent 2)
- [ ] The same test sends a Deposit and counts the blocks from the send to the result. The Deposit needs more blocks than the Pass. (intent 2)
- [ ] The same test sends a Pass and, before the next block, a Deposit. No transaction runs before the next block. In that block, the external message of the Pass runs before the external message of the Deposit. (intent 2)
- [ ] An automated browser test in simulated mode with a fake browser clock loads the page with `?blockMs=400`, on the test table with 2 seated players. The test presses Pass on the on-turn card and moves the fake clock 400 ms at a time. Through the test handle, the test reads the block of the last transaction of the Pass. Up to that block and in it, the reaction shows "sending", Pass shows a spinner, and the round history shows no entry of the Pass. At the next block, the reaction shows "ok", and the round history shows the entry of the Pass. (intent 12)
- [ ] The same test presses the button "Deposit" of a seated player and presses "Deposit 10 DGS" in the popover. The submit button shows "Confirming…" until the finality block of the Deposit. At that block, the reaction shows the change of the player balance, and the balance readout of the row shows the new player balance. (intent 12)
- [ ] The same test lets the turn expire. From the turn deadline until the finality block of the Timeout, the Timeout overlay shows the state Waiting. The simulated maintainer sends one Timeout for that round. At the finality block, the overlay shows "Timed out". (intents 2 and 12)
- [ ] An automated browser test in simulated mode with a fake browser clock loads the page with `?blockMs=0`. The test presses Pass and does not move the fake clock. The reaction shows "ok", and the round history shows the entry of the Pass. (intent 2)
- [ ] An automated browser test with a fake browser clock loads the page with no `?blockMs=`. The test presses Pass and moves the fake clock 800 ms forward. The reaction still shows "sending". (intent 2)
- [ ] An automated browser test loads the page with `?blockMs=-1`. The page shows "⚠ The simulated chain did not start." with the error name `BlockIntervalInvalid` and the button "Reload". (intent 12)
- [ ] An automated browser test in testnet mode with a fake backend and a fake browser clock seats Alice, Bob and Carol and lets the turn of Alice expire. A state message holds a prediction of a Timeout of Alice, with the predicted turn of Bob. In the same render, the Timeout overlay of Alice shows "Alice has timed out", the pending mark and the enabled button "Timed out, next round". The rows of Alice and Bob show the pending mark. The status bar shows the current turn of the confirmed copy and the last Timeout "sent". The overlay covers Pass and Shoot. (intents 13 and 14)
- [ ] The same test clicks "Timed out, next round". The card shows the predicted turn of Bob: the header with the pending mark, the time readout "≈ <s> s left" with `<s>` equal to the send time of the Timeout plus the turn time less the chain time, and the readouts. The card shows no gate cards, no bet controls, no High or Low choice, no outcome tiles, no Pass and no Shoot. The row of Bob shows "on turn · ≈ <s> s left" with the same `<s>`, and the Next step line shows "Wait for the chain to start the turn of Bob.". The fake relay receives no BOC. (intents 14 and 15)
- [ ] The same test sends the confirmed state: a state message with the events `RoundEnded` (Timeout of Alice) and `RoundStarted` of Bob, the turn of Bob with gate cards and a turn deadline, no prediction and a removed prediction with the outcome confirmed. The page shows no pending mark. The card shows the turn screen of Bob with the gate cards and enabled Pass and Shoot, and its countdown reads the turn deadline. No second "Timed out" screen of Alice shows, and the page shows no rollback line. (intents 13 and 14)
- [ ] A second run of the same test sends the confirmed state before the click. The overlay of Alice stays and loses only the pending mark. After the click, the card shows the turn screen of Bob. (intent 14)
- [ ] An automated browser test in testnet mode with a fake backend runs one case for each rollback reason of a predicted Timeout of Alice: `exitCode` 1304, `messageExpired`, `roundChanged` and `timeoutFailing` with the exit code 1100 in the maintainer field. Each case clicks "Timed out, next round" first. After the state message of the rollback, the card shows the confirmed state: the turn screen of Alice with the overlay Waiting, or Stuck for `timeoutFailing`, or the state of the changed round for `roundChanged`. The rollback line shows "⚠ Prediction rolled back: Timeout of Alice." and the reason text of the reason, with the code and its name for `exitCode`. The round history shows a rolled-back entry with the chip "⚠ rolled back" and the same reason text above the older entries. The page shows no pending mark. A click of "Dismiss" hides the line and sends no message. (intents 7 and 13)
- [ ] An automated browser test in testnet mode with a fake backend sends a prediction of a Timeout of Alice with the predicted turn of Bob. Then it sends the confirmed state with the turn of Carol, after a Join of Carol that came first, and a removed prediction with the reason `differs`. The card shows the turn screen of Carol with no pending mark, and the rollback line and the rolled-back entry show the reason text of `differs`. (intents 7 and 13)
- [ ] An automated browser test in testnet mode with a fake backend opens a table page whose first state message holds a removed prediction with the outcome rolled back. The round history shows its rolled-back entry, and the page shows no rollback line. (intent 7)
- [ ] An automated browser test in testnet mode with a fake backend presses Pass on the card of Alice. The fake relay returns a hash, and the next state message holds a prediction of a Pass with that hash and the predicted turn of Bob. With no click, the card shows the predicted turn of Bob, and the result area of the row of Alice shows "Pass (card) · sending". After the confirmed state with an event that has that hash, the row of Alice shows "ok", and the page shows no pending mark. (intents 13 and 14)
- [ ] An automated browser test in testnet mode with a fake backend covers misuse cases 46 to 49. Alice has her first Timeout in a row from before. The table has max seats 3, and Alice, Bob and Carol are seated. A prediction of the second Timeout of Alice removes her seat, with the predicted turn of Bob. The row of Alice moves to the bench players with the pending mark. Its seat button shows Join and is disabled, and its button "Withdraw" and the Withdraw option of the popover are disabled. The seat button of Bob (Leave) and the seat button of the bench player Dave (Join) are disabled. Each hint shows "The chain did not confirm the Timeout of Alice yet. The confirmation enables this control.", on the pointer and on the keyboard focus. The fake relay receives no BOC for the presses. After a rollback with the reason `exitCode` 1304, Alice is seated again, her seat button shows Leave and is enabled, and the buttons of Bob and Dave follow the confirmed copy. A second run sends the confirmed state in place of the rollback: the seat button of Alice shows Join and is enabled. (intent 15)
- [ ] An automated browser test in testnet mode with a fake backend sends a prediction of a Leave of Carol, who is not on turn. The row of Carol moves to the bench players with the pending mark, and the card shows no change. After a rollback with the reason `exitCode` 1201, Carol is seated again, and the round history shows the rolled-back entry of the Leave of Carol. (intents 7 and 13)
- [ ] An automated browser test in testnet mode with a fake backend closes the table channel while a prediction shows. The estimated countdown and each pending mark show in the muted color. (intent 12)
- [ ] An automated browser test in simulated mode lets one turn time out, presses Pass on the card and presses Leave of a seated player. The page shows no pending mark, no rollback line and no rolled-back entry at any time. (`architecture.md` intent 12)
- [ ] A unit test of the testnet snapshot gives a state message with a prediction. The table view holds the predicted copy with a turn that has no gate cards and no turn deadline, and its confirmed values stay those of the confirmed copy. A search of the source files of `apps/web/src` other than test files finds no import of `apps/backend/src/prediction-rules`. (`architecture.md` intent 1)
