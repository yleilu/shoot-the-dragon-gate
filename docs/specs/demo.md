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
7. Each table event that changes a seat or a turn (a skip, a seat removal, a Timeout and a round with adjacent gates) must leave a trace in the console that the tester can see.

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
- **Player name:** the label that the console gives each player wallet. The page shows a player by this label.
- **Wallet balance:** the DGS balance of the jetton wallet of a player wallet.
- **On-turn card:** the card on a table page that follows the player on turn. It shows the readouts of that player and holds the bet controls, Pass and Shoot (see *On-turn card*).
- **Max bet:** the largest bet that the bet limits of `gameplay/round.md` allow for the player on turn (see *On-turn card*).
- **Shoe copy:** the copy of the shoe of a table that the console keeps from the events of the table (see *Shoe copy*).
- **Next cards control:** the test control that sets the cards of the next round (see *Next cards control*).
- **Queue copy:** the copy of the next-card queue of the test table that the console keeps (see *Next cards control*).
- **Waiting turn:** a turn of a table whose gate cards are drawn and whose hit card is not drawn. It waits for a Shoot, a Pass, a Timeout or a Leave of the player on turn.
- **Filler:** the one extra card that the console puts first in a `SetNextCards` list during a waiting turn, so that the waiting turn draws it as its hit card (see *Next cards control*).
- **Screen:** one view of the on-turn card (see *On-turn card*). It is the turn of the player on turn, an adjacent-gates card, a Timeout overlay or a removal screen.
- **Waiting screen:** an adjacent-gates card, a "Timed out" overlay or a removal screen. Each one waits for a click of the tester (see *On-turn card*).
- **Removal screen:** the screen of the on-turn card that shows a seat removal at a turn start (see *On-turn card*).
- **Skip mark:** the mark on the row of a seated player who has a pending skip (`gameplay/table-flow.md`, *Turn start*). See *Page layout*.
- **Test handle:** the object that the chain connection of simulated mode gives the browser tests. A test reads the state through it. A test can also send `SetNextCards` through it, with no control of the page.
- **Lag line:** the line at the top of the on-turn card that tells the tester that the card is behind the chain (see *On-turn card*).
- **Test table:** the one TestGameTable that the chain connection of simulated mode deploys directly, with no lobby, when the simulated chain starts (see *Chain connection*).
- **Lobby table:** a GameTable that GameLobby opened.

### Code location

Serves intent 1.

- The console code is in `apps/web` (see `repository.md`). It is a member of the Bun workspace.
- The console uses the TS wrappers from `packages/contracts-ts` to build each message and to read each getter.
- The console reads the game state only from the events and the getters of the contracts (`architecture.md` intent 4).

### Chain connection

Serves intents 2, 3, 5 and 6.

- Each part of the console sends messages and reads state only through the chain connection.
- The chain connection has two versions: one for simulated mode and one for testnet mode. A change of mode changes only the chain connection.
- The simulated mode version creates a `@ton/sandbox` chain in the browser. It deploys the jetton and GameLobby on that chain. It uses no network and no backend.
- The simulated mode version also deploys the test table directly, with the deploy data of a table: the initial state of `contracts/table.md` and an empty next-card queue (`contracts/test-table.md`, *Deploys*). So the start check of the test table passes (`contracts/table.md`, *Start check*, check 7).
- The config of the test table names the maintainer wallet of the simulated chain as its maintainer. So the simulated maintainer can send a Timeout to the test table.
- The test table has 1 deck. A test can set other table parameters.
- GameLobby deploys only GameTable code. So each lobby table has no `SetNextCards`, and only the test table has a next-card queue.
- The simulated mode version holds the simulated maintainer (see *Simulated maintainer*).
- After the deploy, the simulated mode version gives each player wallet its start funding. It adds 10 TON to the player wallet. It mints 200 DGS through the jetton master to the jetton wallet of that player. It also adds 1 TON to the maintainer wallet. A test can set a smaller TON amount for the maintainer wallet. These amounts are design values of the console, not rules of the contracts.
- The testnet mode version sends messages to TON testnet and reads the state as `architecture.md` sets for a client. It uses production GameTable contracts only (principle 3).
- The testnet mode version reads the address of the maintainer wallet and the number of Timeouts that it sent from the backend. It reads the TON balance of that wallet from TON testnet.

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

1. **Tables:** a list of the tables. Each entry opens the page of that table. In simulated mode, the first entry is the test table, with the label "Test table". The lobby tables follow it. In testnet mode, the list holds only the lobby tables.
2. **Open a table:** a form that sends `OpenTable` to GameLobby (see `contracts/lobby.md`). When the lobby refuses the open, the form shows the `TableOpenRefused` code. See *Open a table form*.
3. **Open log:** a list of each `OpenTable` request that the console sent, with its result.
4. **Player wallets:** one row for each player wallet, with its TON balance and its DGS balance. In simulated mode, each row also has the faucet buttons (see *Test controls*).
5. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the maintainer status (see *Maintainer status* and *Status bar*).

The lobby checks each open (principle 1). The console decides no result.

The page of a table shows these areas:

1. **Round area:** the current round, the pot, the seat ring and the round history. See *Round area*.
2. **On-turn card:** the readouts and the actions of the player on turn. See *On-turn card*.
3. **Seated players:** one row for each seated player, in the seat order.
4. **Bench players:** one row for each bench player.
5. **Status bar:** a bar that stays at the bottom of the page while the page scrolls. It shows the two Timeout values (the current turn and the last Timeout) and the maintainer status. See *Timeout status*, *Maintainer status* and *Status bar*.

Each player row has these parts:

- A balance popover for the jetton balance of the wallet. It holds the action Deposit: a jetton transfer from the wallet to the table (see `contracts/jetton.md`).
- A balance popover for the player balance in the table. It holds the action Withdraw.
- The actions Join, Leave, Shoot and Pass.
- The result of the last action of the row. When the table refuses the action, the row shows the error code and its name (*Visual style*). For example, a Join from a player whose player balance is less than one blind shows `1203 JoinBelowBlind`, and the seated players stay unchanged.
- The skip mark, on the row of a seated player with a pending skip.

The table checks each action, also Deposit and Withdraw (principle 1). The console decides no result.

**Skip mark.** The console reads the pending skips from the events of the table:

1. A `TurnSkipped` event of a player sets the skip mark on the row of that player.
2. A `RoundStarted` event of that player removes the mark. The table started the turn, so it removed the pending skip.
3. A `SeatRemoved` event of that player removes the mark with the row.

The mark has the mark ⚠ (*Visual style*). Its text tells the tester that the table skipped the turn of the player. It also tells the tester that the player must deposit to one blind or more before the next turn of that player. Else the table removes the seat at that turn. The hint of the mark shows the amount that the player needs: one blind less the player balance.

### Status bar

Serves intents 1 and 6.

The status bar of the lobby page and of each table page is one line high: each item of the bar is in the same row. These rules keep it one line high:

1. At a page width of 1280 px or more, the bar never wraps, also with the longest values that it can show.
2. The bar has room for each value up to these bounds:
   - A round id of 4 digits, in the last-Timeout value.
   - A Timeout count of 3 digits, in the maintainer status.
   - A TON balance of 4 digits and 3 decimals, in the maintainer status.
   - The time of "Timeout due at <time>", in a fixed format with hours, minutes and seconds.
3. The bar shows the address of the maintainer wallet shortened. Its hint shows the full address.
4. A value above its bound shortens to fit, and its hint shows the full value. The bar stays one line high.

The bar stays at the bottom of the page, so it covers the part of the page below it. The page keeps each control reachable:

1. The page keeps an empty space at its end. The space is at least as high as the bar.
2. The page sets a scroll padding at its bottom, equal to the height of the bar.
3. So each control of the page can scroll to a place above the bar, and a scroll of a control into view stops above the bar.

### Round area

Serves intents 1 and 7.

The round area of a table page has these parts:

1. **Next step line:** a line at the top of the area. It tells the tester the next action, from the state of the table. Examples:
   - The seated players are fewer than the minimum players: join more players.
   - A turn waits: Shoot or Pass for the player on turn.
   - The turn is expired: wait for the Timeout.
   - The maintainer state is too low: press "Faucet +10 TON".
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
   - The player on turn is at the top of the ring. The other seated players follow clockwise, in the seat order.
   - When the pointer is on a player of the ring, the ring shows these values of the player:
     - The player name and the place in the seat order.
     - The player balance and the wallet balance.
     - The pot blind, paid or due.
     - The Timeout count.
5. **Round history:** below the other parts, in an area that scrolls. It shows one entry for each ended round, each skip and each seat removal. The newest entry is first, by the `lt` of its events:
   - **Round:** the console reads the entry from the events `RoundStarted` and `RoundEnded`. The entry shows the round id, the player name, the cards, the choice, the bet, the outcome and the money change.
   - **Skip:** the console reads the entry from a `TurnSkipped` event. The entry shows the player name and tells the tester that the table skipped the turn, because the player balance was less than one blind. A skip has no round id, no cards and no money change (`gameplay/table-flow.md`, *Turn start*).
   - **Seat removal:** the console reads the entry from a `SeatRemoved` event with the reason ShortTurn or Timeout. The entry shows the player name and the reason. A Leave gets no entry of this kind, because the tester sent it.

The round area shows no turn deadline. The on-turn card and the status bar show it.

### On-turn card

Serves intents 1 and 7, `gameplay/round.md` intents 3, 4 and 6, and `gameplay/table-flow.md` intent 6.

The on-turn card follows the player on turn. After a Shoot or a Pass, the card shows the next player on turn by itself. After a round with adjacent gates, after a Timeout and after a seat removal at a turn start, the card waits for a click of the tester. See **Adjacent gates**, **Timeout overlay** and **Removal screen** below. When more screens wait, the lag line lets the tester skip them (see **Lag line** below).

The table charges the pot blind when the first turn of a player in a pot starts (`gameplay/table-flow.md` intent 2). So the readouts already show the values after the pot blind of the current turn.

**Readouts.** The card shows these values of the player on turn:

- **Balance:** the player balance.
- **Pot:** the pot size.
- **Wallet:** the wallet balance.
- The time to the turn deadline.

**Bet amount.** The card holds these bet controls:

- A quick strip with 5 steps:
  - **Min:** one blind.
  - **25%**, **50%** and **75%:** that part of the pot, rounded down to the smallest unit of DGS.
  - **Max:** the max bet.
- The buttons − and +. Each press changes the bet amount by one blind. The buttons do not stop at the max bet.
- A slider from Min to Max.

A quick step whose amount is above the max bet is disabled.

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

**Deadline lock.** When the chain time is 2 s or less before the turn deadline, the bet controls and the High or Low choice are disabled. Pass and Shoot stay enabled, because the table checks the turn deadline (*Visual style*). In testnet mode, the card uses the current time that the chain connection gives.

**Adjacent gates.** When the gate ranks are adjacent, the round has no move (`gameplay/round.md` intent 1). The card then shows only the gate cards and one button, "No move, next round". It shows no bet controls, no Pass and no Shoot.

- The card stays until the tester clicks the button. Then the card shows the next player on turn.
- The button sends no message. The table already moved the turn in the same message that drew the gate cards.
- While the card waits, the turn of the next player already runs on the chain. The status bar shows its turn deadline.
- The console does not pause the chain time while the card waits, also in simulated mode.

**Timeout overlay.** When the turn is expired, a dim overlay covers the card. The tester must see what happened before the card moves on. The overlay has these states:

1. **Waiting:** the simulated maintainer or the backend did not send the Timeout yet, or sent it and the table did not confirm it yet. The overlay tells the tester that the turn is expired and that the console waits for the Timeout. It shows no button.
2. **Stuck:** the maintainer state is too low, so the maintainer sends no Timeout (see *Simulated maintainer*). The overlay tells the tester that the maintainer TON is too low. It shows no button.
3. **Timed out:** the table confirmed the Timeout. The overlay shows these lines and one button, "Timed out, next round":
   - The text "<name> has timed out", with the player name in place of `<name>`.
   - At the second Timeout in a row for the player, a line that tells the tester that the player leaves the seat.
   - The player name of the next player on turn.

The next player on turn in the overlay is the player of the screen that the click shows next. When a different waiting screen waits for a click, it is the player of the next one. Else it is the player on turn on the chain.

The card moves to the next player on turn only when the tester clicks "Timed out, next round". The button sends no message. The table already moved the turn in the Timeout message. The console does not pause the chain time while the card waits.

**Removal screen.** A turn start removes the seat of a player when the player balance is less than one blind at the second turn in a row (`gameplay/table-flow.md` intent 6). Then the card shows the removal screen. The console reads it from a `SeatRemoved` event with the reason ShortTurn. The screen shows these lines and one button, "Seat removed, next round":

- The text "<name> lost the seat", with the player name in place of `<name>`.
- A line that tells the tester the reason. The player balance was less than one blind at two turns in a row of that player.
- The player name of the next player on turn. The rule of the Timeout overlay applies: it is the player of the next waiting screen, else the player on turn on the chain.

The card moves to the next player on turn only when the tester clicks "Seat removed, next round". The button sends no message. The table already removed the seat and moved the turn in the same message. The console does not pause the chain time while the card waits.

A seat removal after the second Timeout in a row gets no removal screen. The Timeout overlay already tells the tester that the player leaves the seat. A Leave gets no removal screen, because the tester sent it.

**Lag line.** The card shows its screens in the `lt` order of their events. Each waiting screen waits for a click, and the chain time does not pause. So the chain can move several rounds ahead of the card, and a turn can start and time out before the card shows it.

- When at least one waiting screen waits after the shown screen, the card shows the lag line at its top.
- The lag line shows the text "Chain is at round <N>, <K> screens left", with "screen" in place of "screens" when `<K>` is 1. `<N>` is the round id of the current round on the chain. `<K>` is the number of waiting screens after the shown screen.
- The lag line has the button "Skip to now". A click drops the shown screen and each waiting screen at once. The card then shows the current state on the chain: the turn of the player on turn now, or no turn. When that turn is expired, the card shows the Timeout overlay of that turn.
- The click sends no message. The console does not pause the chain time, also while the lag line shows.
- After the click, no screen waits. So the next Timeout overlay names the player on turn on the chain as the next player on turn (see **Timeout overlay** above).

### Shoe copy

Serves intent 4 and `gameplay/round.md` intent 2.

The console keeps a shoe copy for each table. The copy uses only the events and the getters (*Code location*):

1. At the deploy, the shoe copy is a full shoe for the deck count of the table (`gameplay/cards.md`).
2. Each card value in a `RoundStarted` event and in a `RoundEnded` event removes one card of that value from the shoe copy.
3. Before the console removes the gate cards of a `RoundStarted` event, it applies the reshuffle rule of `gameplay/cards.md` to the shoe copy.

The number of cards in the shoe copy equals `cardsLeft` of `get_shoe()`.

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

After the table confirms a Timeout, the turn already moved to the next player. So the status bar of a table page shows two Timeout values:

1. **Current turn:** "Timeout due at <time>" while a turn waits, or "no turn". The status bar reads the turn deadline from the contracts.
2. **Last Timeout:** the state of the last Timeout of the table, "sent" or "confirmed", with its round id. Before the first Timeout of the table, the value is "none".
   - "sent": the maintainer sent the Timeout, and the table did not confirm it yet. The status bar reads the send state from the chain connection. In testnet mode, the chain connection reads it from the backend. In simulated mode, it reads it from the simulated maintainer.
   - "confirmed": the table accepted the Timeout. The status bar reads this from the contracts.

The chain connection gives the status bar the two Timeout values and no send, in each mode. So the status bar code is the same in both modes (intent 3).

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

- **Next cards:** sets the cards of the next round through `SetNextCards` to the test table (see *Next cards control*).
- **Chain time:** moves the chain time forward by an amount that the tester chooses, for example past the turn deadline (see *Chain time*). It sends no message.
- **Faucet:** two buttons in each player wallet row of the lobby page, "+10 TON" and "+100 DGS". "+10 TON" adds 10 TON to that player wallet on the simulated chain. "+100 DGS" mints 100 DGS through the jetton master to the jetton wallet of that player. These amounts are design values of the console, not rules of the contracts. The faucet sends no message to a table.

  The faucet also covers the maintainer wallet. The status bar of the lobby page and of each table page has the button "Faucet +10 TON". It adds 10 TON to the maintainer wallet on the simulated chain. This amount is a design value of the console. The maintainer faucet sends TON only. It gives the page no access to the maintainer key and no send of a Timeout.

In testnet mode, the console shows none of these controls.

### Next cards control

Serves intent 4.

The next cards control exists only in simulated mode. It is the button "Next cards…" in the test controls of a table page. The button opens a small popover below the button. The popover is not a drawer and not a full modal.

The button is enabled only on the page of the test table. On the page of a lobby table, the button is disabled. Its hint tells the tester that the table runs the production build, which has no next-card queue.

The control sets the cards of the next round only. The popover has these parts:

1. **Presets:** 4 buttons. Each button fills the 3 rank selects. The ranks are design values of the console. The table gives each rank by its name (A, 2 to 10, J, Q, K):

   | Preset | Gate 1 | Gate 2 | Hit card |
   |---|---|---|---|
   | Inside | 3 | 9 | 5 |
   | Post | 3 | 9 | 9 |
   | Equal (equal gates) | 6 | 6 | 8 |
   | Adjacent (adjacent gates) | 5 | 6 | none |

2. **Rank selects:** 3 selects, Gate 1, Gate 2 and Hit card. Each select offers the ranks A to K. When the gate ranks are adjacent, the Hit card select is disabled.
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
7. **Message result:** after Send or Clear, the popover shows the result of the message: accepted, or the error code and its name (`contracts/test-table.md`).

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
3. Then the chain connection sends the Pass, the Timeout or the Leave. No tick runs between the two messages.

So the cards of the popover still deal the next round. The tester presses no control for this `SetNextCards`. The chain connection records it as it records each other message, and the message result of the popover shows its result.

The table can refuse the Pass, the Timeout or the Leave of step 3. Then the turn still waits, and its hit draw takes the first card of the queue. So the chain connection sends `SetNextCards` again, with the list that the queue copy held before step 2. That list has the filler first, then the other cards. It sends this message from the same wallet. The queue copy then marks the filler again (**Queue copy**, step 1). So the queue copy and the queue match again, and the filler is again the hit card of the waiting turn.

**Suits.** The tester picks only ranks. The console picks the suit of each card in the order of the draws:

1. The card value of a card is `rank + 13 × s`, with the suit index `s` from 0 to 3.
2. For each card, the console takes the lowest `s` that the shoe copy holds. The cards before it in the list count as removed.
3. So each repeat of a rank in the list gets the next suit. In a table with 1 deck, no card value repeats.
4. So `SetNextCards` from the console does not fail with `1702 NotInShoe` while the shoe copy holds the cards.

When the shoe copy holds no card of a rank, the console sends the card value with `s` = 0. The table refuses it, and the popover shows the error code (*Visual style*).

**Queue copy.** The console keeps the queue copy, because TestGameTable has no getter for the queue:

1. When the table accepts `SetNextCards`, the queue copy becomes the list of the message. When the list starts with a filler, the console marks the first card of the queue copy as the filler. Else no card of the queue copy has the filler mark.
2. When the shoe copy removes a card (*Shoe copy*, step 2), the console also removes the first card of the queue copy, with its filler mark. An empty queue copy stays empty.

### Wallets

Serves intent 1.

- Each player wallet of the console is a custodial test wallet.
- In simulated mode, the console keeps the keys of the custodial test wallets only in memory. It writes no key to the storage of the browser or to a file.
- In simulated mode, the maintainer wallet is a wallet of the simulated chain. Only the simulated maintainer sends messages from it. The page has no access to it. A TON transfer into the wallet, for example from the maintainer faucet, is not access to it.
- In testnet mode, the console holds no maintainer key.
- A testnet key of the console never holds real funds.

### Hosting

Serves intent 1.

The console is a static app on Cloudflare Workers Static Assets.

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
- The page never blocks a bad value that a contract checks. The contract refuses the value, and the page shows the error code and its name (`contracts/table.md`, *Error codes*).

### Exceptions to full automation

Serves principle 8.

Each acceptance criterion for simulated mode runs with no human step. It is an automated browser test, a test of the chain connection or a search.

The one exception in simulated mode is the visual layout and the look of the pages (*Page layout*, *Visual style*). A human checks them, because a test cannot judge whether a layout reads well. The rules of *Status bar* are not a part of this exception. An automated browser test checks them.

A game in testnet mode needs testnet TON and a deployed backend. The operator must send TON to the wallets of the console and to the maintainer wallet of the backend. So this check cannot run with no human step.

## Acceptance criteria

- [ ] One page of the console shows at least two player rows and the status bar. Each row has Join, Leave, Shoot and Pass, and its balance popovers have Deposit and Withdraw. (intent 1)
- [ ] In each mode, the page has no control that sends a Timeout or another message of the maintainer. A search of the page components of `apps/web` finds no build of a Timeout message. The search finds it only in the simulated maintainer of the chain connection. (intent 1)
- [ ] `apps/web/package.json` declares Vite, React, TypeScript, Tailwind CSS 4 and Jotai. `apps/web/components.json` exists for shadcn/ui. `bun install` and the build of `apps/web` succeed at the root. (MM1)
- [ ] With the network blocked, the console in simulated mode plays a full game: two players deposit, join, shoot and pass, and one player leaves and withdraws. (intent 2)
- [ ] A search of `apps/web` finds the `@ton/sandbox` import and each testnet import only in the chain connection module. (intent 3)
- [ ] An automated browser test in simulated mode opens a table through the lobby. The first entry of the table list of the lobby page is the test table, with the label "Test table". The lobby table follows it. (intent 4)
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
- [ ] An automated browser test in simulated mode, on the test table, sets adjacent gate ranks with the next cards control. The on-turn card shows the button "No move, next round" and no bet control, no Pass and no Shoot. The card stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. (intent 4)
- [ ] An automated browser test in simulated mode lets a turn expire. Before the Timeout succeeds, a dim overlay covers the on-turn card and shows no button. After the Timeout succeeds, the overlay shows the text "<name> has timed out" with the player name, the player name of the next player on turn, and the button "Timed out, next round". The card stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. When a round with adjacent gates follows the Timeout and waits for a click, the overlay names the player of that round. (intent 2)
- [ ] At the second Timeout in a row for the same player, the overlay also tells the tester that the player leaves the seat. (intent 2)
- [ ] An automated browser test in simulated mode, on the test table, uses a bench player whose player balance is less than one blind. The test presses Join on the row of that player. The row shows `1203 JoinBelowBlind`. The seated players, the seat ring and the bench players stay unchanged. After a deposit of one blind, a press of Join seats the player. (intent 1, `gameplay/table-flow.md` intent 8)
- [ ] An automated browser test in simulated mode runs on the test table with 3 seated players. The test uses the next cards control, and a Shoot of player C ends with a player balance less than one blind. At the next turn of C, the table skips the turn. The round history shows a skip entry with the name of C, and the row of C shows the skip mark. The skip mark tells the tester that C must deposit before the next turn of C. (intent 7, `gameplay/table-flow.md` intent 6)
- [ ] The same test makes no deposit for C. At the next turn of C, the table removes the seat of C. The on-turn card shows the removal screen. The screen shows the text "C lost the seat", the reason line, the name of the next player on turn and the button "Seat removed, next round". The round history shows a seat removal entry for C. The screen stays until the test clicks the button. The click sends no message, and the card then shows the next player on turn. (intent 7, `gameplay/table-flow.md` intent 6)
- [ ] A second run of the same test deposits one blind for C after the skip. At the next turn of C, the table charges the pot blind, the round starts, and the skip mark is removed. No removal screen shows. (intent 7, `gameplay/table-flow.md` intent 6)
- [ ] An automated browser test with a fake browser clock in simulated mode leaves the removal screen with no click. The test moves the fake clock past the turn deadline of the next player, and the Timeout of that turn succeeds. The card still shows the removal screen, with the lag line "Chain is at round <N>, 1 screen left". A click of "Skip to now" drops both screens and sends no message. (intent 7)
- [ ] A test of the chain connection of simulated mode puts the filler first in the queue copy during a waiting turn. It then sends a Pass of the player on turn, and the table refuses it. For example, the Pass carries less TON than its minimum TON. The chain connection records a `SetNextCards` without the filler, the refused Pass, then a `SetNextCards` with the earlier list, filler first. After it, the queue copy equals that list, and its first card has the filler mark. (intent 4)
- [ ] With the maintainer state too low and an expired turn, the overlay shows no button. (intent 6)
- [ ] An automated browser test with a fake browser clock in simulated mode, on the test table with 3 seated players, sets adjacent gate ranks with the next cards control. The adjacent-gates card waits, and the test does not click it. The test moves the fake clock past the turn deadline of the next player, and the Timeout of that turn succeeds. The card still shows the adjacent-gates card, with the lag line "Chain is at round <N>, 1 screen left" at its top. `<N>` is the round id of the current round on the chain. The test clicks "Skip to now". The click sends no message. The card then shows the turn of the player on turn on the chain, and no lag line. (intent 1)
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
- [ ] In testnet mode, the status bar shows the current-turn value from the turn deadline. After the backend sends a Timeout, the last-Timeout value shows "sent" with its round id, from the send state of the backend. (intent 3)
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

## Open questions

- How does the console store the custodial test keys in testnet mode?
- Which backend message gives the status bar the send state of a Timeout ("sent"), the address of the maintainer wallet and the number of Timeouts that it sent? The backend API does not set them yet.
