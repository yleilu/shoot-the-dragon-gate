---
title: P4 — Predicted results of table game play
created: 2026-12-22T02:24:36+08:00
tags:
  - prd
  - shoot-the-dragon-gate
type: prd
status: draft
---

# P4 — Predicted results of table game play

## Purpose

In testnet mode, the console shows the result of a Timeout only after the chain confirms it. The tester waits for the alarm of the backend, the chain and the next read of the table object. The Timeout overlay shows "Waiting" during that time. This work lets the console show a predicted result at once, so that the console moves faster. The contract stays the only authority (principle 1). A prediction decides nothing. The confirmed chain state always replaces it.

Findings, from the code of `dev` at `99c1f36`:

1. **The backend knows the Timeout before the chain does.** `TableObject.sendTimeout` in `apps/backend/src/table-object.ts` sends each Timeout and writes the in-flight marker. The stored table copy (`TableCopy` in `apps/backend/src/table-fold.ts`) holds each seat with its `timeoutCount`, `paid` and `pendingSkip`, each balance, the pot and the player on turn. So at send time the backend knows whether the Timeout is the first or the second in a row.
2. **The effect of a Timeout does not change until the draw.** `handleTimeout` in `contracts/contracts/handlers.tolk` ends the round, adds 1 to the timeout count and removes the seat at a count of 2. Then it runs the pot check and `advanceTurn`. Steps 1 to 5 of `advanceTurn` in `contracts/contracts/seats.tolk` use only values of the copy. These are the seat count, the seat after the cursor, the short-turn skip or removal, and the blind charge. Step 6 draws the gate cards.
3. **The draw is not predictable off-chain.** `randomPick` in `contracts/contracts/shoe.tolk` calls `random.initialize()` and `random.range()` at transaction time (`gameplay/cards.md`, `contracts/table.md`, *Shoe*). A client cannot know the gate cards, the hit card, an adjacent-gates round or the new turn deadline before the transaction. Only a validator can (`gameplay/cards.md` intent 2).
4. **A Timeout can fail.** The checks of `handleTimeout` fail with `1304 WrongRoundId` when the player acted first, with `1303 TurnNotExpired` before the deadline, and with `1100 NotEnoughTon` when the attached TON is too low. A message that the maintainer wallet cannot pay for never reaches the chain. The table object then reaches the re-check time of its marker. After 3 failed Timeouts for one round id, the table object stops its Timeouts (`timeoutsStopped` in `apps/backend/src/timeout-schedule.ts`).
5. **Before confirmation, a Shoot or a Pass of the next player fails.** The turn on the chain is still the turn of the timed-out player. So the table refuses the message of the next player with `1301 NotOnTurn`. A Shoot or a Pass of the timed-out player fails with `1302 TurnExpired`. Also, the console has no gate cards for the next turn until confirmation.
6. **The Timeout overlay reads only confirmed events.** `overlayState` in `apps/web/src/game/card-wait.ts` gives `timedOut` only for a `RoundEnded` Timeout event in the round history. `demo.md`, *On-turn card*, **Timeout overlay** state 1 sets "Waiting" until the table confirms the Timeout.
7. **The relay sees each player message before the chain does.** The relay (`apps/backend/src/relay.ts`) gets each signed message of the console. So the backend can predict a Pass, a Leave or a Join at relay time too.
8. **The test table can set the next cards.** On TestGameTable, the queue copy of the console gives the next cards (`demo.md`, *Next cards control*). A lobby table has no queue.
9. **Simulated mode has no wait.** The simulated maintainer sends the Timeout, and the sandbox applies it in the same step (`apps/web/src/chain/simulated/maintainer.ts`).
10. **A prediction differs from the chain in few cases.** The backend copy and the contract use the same rules on the same input (R28). The backend relays each player message of the console, so it can fold a relayed Leave or Join into the prediction at once (R31). `apps/web/src/chain/simulated/table-fold-differential.test.ts` already compares the fold of `apps/backend/src/table-fold.ts` with the contract on the sandbox.
11. **Two inputs can still change the next player.**
    - A Join that lands before the Timeout. A Join takes the next seat key (`contracts/contracts/seats.tolk:45-46`). The next player is the first seat key above the cursor, else the first seat (`seats.tolk:67-68`). So when the player on turn holds the last seat, the new seat is the next player, not the first seat. The backend relays this Join, but at send time it does not know whether the Join or the Timeout lands first.
    - A Leave or a Join from a different TON client. The relay does not see such a message (`docs/specs/architecture.md:122`).

Inventory of the game play messages of a table (R10 to R20 and R24 to R27 hold the rules):

| Message | Predictable before confirmation | Not predictable | Revert cases | Blocked until confirmation (R25) | Value to a viewer |
|---|---|---|---|---|---|
| Timeout (backend, at send) | Round end, timeout count, seat removal at the second Timeout, pot check, the next player, a short-turn skip or removal, the blind charge, a turn of none when too few seats stay | Gate cards, hit card, adjacent-gates rounds, new turn deadline, new round id | Failed transaction (1303, 1304, 1100), player acted first, message expired, Timeouts stopped | Shoot, Pass and Leave of the next player. Join and Withdraw of each removed player. Join of a bench player when a removal frees a seat of a full table | High: the "Waiting" overlay goes at once |
| Pass (backend, at relay) | Round end, timeout count of 0, then the same turn start values as a Timeout | The same values as a Timeout | Refused transaction (1300, 1301, 1302, 1100), relay refusal, message expired | Shoot, Pass and Leave of the next player. Join and Withdraw of a player that a short turn removes | Medium: the card moves to the next player at once |
| Leave (backend, at relay) | Seat removal. When the player is on turn: round end and the same turn start values as a Timeout | The same values as a Timeout | Refused transaction (1201, 1100), relay refusal, message expired | Join and Withdraw of the leaving player. Join of a bench player at a full table. For a player on turn: Shoot, Pass and Leave of the next player | Medium for a player on turn, low else |
| Join (backend, at relay) | A new seat at the end of the seat order. Whether a turn starts | Gate cards and deadline of the first turn | Refused transaction (1200, 1202, 1203, 1100), relay refusal, message expired | Leave, Join and Withdraw of the joining player. Join of a bench player when the new seat fills the table | Low. Not predicted (R18) |
| Shoot (backend, at relay) | Only that the round ends and that the turn passes | Hit card, outcome, money change, pot check, blind charge of the next player | Refused transaction (1300 to 1302, 1400 to 1403, 1100), relay refusal, message expired | Shoot, Pass and Leave of the shooting player and of the next player | Low. Not predicted (R19) |
| Turn start with adjacent gates | Nothing | Each value: the draw decides it | None | None | None |
Out of scope, by the scope of R8: Deposit, Withdraw, wallet balances, jetton transfers, the lobby list and the open of a table.

## Requirements

- **R1.** At the moment that the backend sends a Timeout, the backend must send the predicted result of that Timeout to the console. The backend must not wait for the chain to confirm the Timeout.
- **R2.** The predicted result of a Timeout must hold these values:
  - The round ends.
  - A second Timeout in a row removes the seat.
  - The turn passes to the next player.
- **R3.** The console must show the predicted state at once, with a mark that tells the tester that the state waits for confirmation.
- **R4.** When the chain confirms the Timeout, the console must remove the mark.
- **R5.** When the Timeout fails, the console must revert the predicted state. An example is a Timeout that fails because the maintainer TON is too low.
- **R6.** Until the chain confirms the Timeout, the console must send no Shoot and no Pass of the next player. The chain still has the old turn, so the table would refuse the message.
- **R7.** P4 must change no contract. The contract stays the only authority. Only an action before the turn deadline succeeds. Only the contract removes a seat. The backend only sends the trigger.
- **R8.** P4 must predict only the results that change the game state of a table. Wallet balances, Deposit, Withdraw, the lobby list, the open of a table and jetton transfers are out of scope.
- **R9.** The backend must predict each Timeout, not only the second Timeout in a row.
- **R10.** A prediction must hold only values that the table copy of the backend gives before the draw (findings 2 and 3):
  - The round end and the timeout count.
  - A seat removal.
  - The pot check.
  - The next player, a short-turn skip or removal, and the blind charge.
  - A turn of none.

  A prediction must never hold gate cards, a hit card, an outcome of a draw, a turn deadline or a new round id.
- **R11.** After a predicted turn pass, the on-turn card must show the next player with the mark of R3. The card shows an estimated countdown: the send time of the predicted message plus the turn time. The card shows no gate cards, no bet controls, no Pass and no Shoot. The confirmed `RoundStarted` event gives the gate cards and the turn deadline, and enables the controls. The countdown can then change by some seconds. This is the console side of R6.
- **R12.** The backend must send the prediction as a separate field of the state message, next to the confirmed table copy. The confirmed copy must never hold a predicted value, so that each client still reads the game state from the events and the getters (`architecture.md` intent 4).
- **R13.** When the confirmed state differs from a prediction, the console must roll back the prediction to the confirmed state, in the same way as a node that leaves a wrong fork of a chain. The console shows a notice of the rollback. An example is a Join that reaches the chain before the Timeout and changes the next player.
- **R14.** In each of these cases, the backend must remove a Timeout prediction, and the console must revert it:
  - The table object finds a failed transaction of the Timeout.
  - The round id on the chain changes with no `RoundEnded` Timeout event.
  - The re-check time passes with no transaction of the Timeout.
  - The table object stops its Timeouts for the round id.

  A second send of a Timeout for the same round id keeps the prediction.
- **R15.** When the console reverts a prediction, the console must show the reason with a reaction or with the state of the Timeout overlay. The reason is the exit code of the failed transaction, `R3 MessageExpired` or the state Timeout failing.
- **R16.** When the relay sends a Pass of the player on turn, the backend must send the predicted result of the Pass. The round ends, and the timeout count of the player becomes 0. The turn start values of R10 follow. R11, R13 and R14 apply, with the refused transaction of the Pass in place of the failed Timeout.
- **R17.** When the relay sends a Leave of a seated player, the backend must send the predicted seat removal. For a player on turn, the prediction also holds the round end and the turn start values of R10.
- **R18.** The backend and the console must not predict a Join. The console shows a Join only from the confirmed state.
- **R19.** The backend and the console must never predict a Shoot: no hit card, no outcome, no money change and no turn pass. The console shows a Shoot only from the confirmed state.
- **R20.** The console must never use the queue copy of the test table to predict a card (finding 8). So the test table and a lobby table show the same predictions.
- **R21.** Only the backend predicts. The console shows the prediction of the state message and makes no prediction of its own. So each browser of a table shows the same prediction.
- **R22.** Predictions apply in testnet mode and in the local demo of P2. Simulated mode makes no prediction, because the sandbox applies each message in the same step (finding 9).
- **R23.** Automated tests must cover each case of R13, R14, R26 and R27, and the send blocks of R6, R11, R24 and R25. Each test runs with no human step (principle 8).
- **R24.** After a predicted seat removal, the removed player must not send a Join to that table until the chain confirms the removal. Until the confirmed state shows that the seat is gone, the console keeps the Join of that player disabled. Its hint names the wait. When the removal reverts, the player keeps the seat, and Join does not apply.
- **R25.** For each prediction of P4, the console must send no action whose chain check depends on a predicted change before the chain confirms that change. The console disables each such action, with a hint that names the wait. When the prediction reverts, the action follows the reverted state.
- **R26.** When the backend sends a predicted Timeout, the Timeout overlay must show "Timed out" with the mark of R3, and its button must work at once. After the click, the card shows the predicted turn of the next player (R11). Shoot and Pass of that turn stay disabled until confirmation (R25). On a rollback, the card returns to the confirmed state and shows the notice of R13.
- **R27.** The round history must keep one entry for each prediction that the console rolls back, with the mark "rolled back". The entry must look different from an entry of a chain event.
- **R28.** The backend prediction must use the same table rules as the contract, on the same input, and must give the same output. So a prediction differs from the chain only when the transaction fails, or when a different message changes the input first (finding 10).
- **R29.** The backend must compute each prediction with one implementation of the turn pass, the seat removal and the pot check. A differential test on the sandbox must compare each prediction with the result of the contract, in the same way as `table-fold-differential.test.ts`.
- **R30.** The rollback path must hold only four steps: detect the difference, roll back to the confirmed state, show the notice of R13 and add the history entry of R27. A rollback is rare (R28), so the path needs no other mechanism.
- **R31.** The backend relays each player message, so it must fold each relayed Leave and Join into the current prediction at once. The predicted next player then follows the seat order: a new Join takes the last seat, and a Leave of the next player moves the turn to the player after it.

## Non-goals

- A change to a contract (R7).
- A prediction of a draw: gate cards, a hit card or an adjacent-gates round.
- Wallet balances, Deposit, Withdraw, jetton transfers, the lobby list and the open of a table (R8).
- The spec changes for this work. A later task changes `architecture.md` and `demo.md`.

## Supersedes

None.

