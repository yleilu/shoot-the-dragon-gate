---
title: P3 — Console interaction fixes
created: 2026-12-22T01:12:00+08:00
tags:
  - prd
  - shoot-the-dragon-gate
type: prd
status: draft
---

# P3 — Console interaction fixes

## Purpose

The test console of `docs/specs/demo.md` must handle each state of the page, and each state must follow good web interaction practice. This PRD holds the fixes from seven inputs:

1. A design draft for the waiting screens of the on-turn card. A waiting screen is an adjacent-gates card, a "Timed out" overlay or a removal screen. While a waiting screen shows, the Next step line and the Timeout overlay read the turn on the chain. So the card of player A can show the expired turn of player B, and that overlay makes the button of player A inert.
2. An audit of the console against an interaction checklist: 10 medium findings (M1 to M10) and 6 low findings (L1 to L6).
3. A design review of the waiting-screen design and of the audit findings. It gave proposals for M1, M4, M5, M6, M9 and M10, and 6 new findings (F1 to F6).
4. A run of the demo. It gave two changes: one control for Deposit and Withdraw in place of the two balance popovers, and fixed seat places on the seat ring (R33 to R35).
5. A request to run the simulated chain at the speed of TON mainnet. So the pending state of each action shows for a real time (R36).
6. A request to monitor the TON balance of each player wallet on the table page (R37).
7. A review of the player row. The row loses Shoot and Pass and gets one Join or Leave button (R38 and R39). Two buttons, Deposit and Withdraw, replace the one control "Move DGS" (R33).

The checklist uses these sources:

- The NN/g usability heuristics and response-time limits.
- WCAG 2.2: status messages, timing adjustable, and pause, stop, hide.
- The Carbon patterns for loading, empty states, notifications and status indicators.
- web.dev offline UX.
- Practitioner articles on dApp transaction states and on disabled buttons.

The core rules of the checklist:

- Each data area has a loading, empty, error, partial and ideal state. A first load never looks like "no data".
- A sent action shows "pending" at once, and each pending item has an end state.
- No status uses color alone. A status change reaches a screen reader.
- A lost connection shows a labelled status, and data that can be old shows its last update.
- A view of the past marks itself as past. A player card shows only the facts of that player.
- A disabled control tells the tester the reason.

In each requirement, "waiting screen", "turn screen", "Next step line", "lag line" and "player on turn" have the meanings of `docs/specs/demo.md`. "Live turn" is the turn that waits on the chain while a waiting screen of a different turn shows on the card.

Each requirement ends with the test that checks it. A test file that does not exist yet is a new file of this work.

## Requirements

**Waiting screens and the live turn**

- **R1.** The console must handle each state of each control and each data area. No state shows a blank page, a false value or a control with no end state. Test: the tests of R2 to R28.
- **R2.** The on-turn card must show one player only: the player of its shown screen. A state or a message of a different player never shows on the card. Examples are the countdown, the expired turn and the Timeout of the live turn. Test: `apps/web/e2e/held-screen.e2e.ts`, 3 cases. They are "adjacent card with a live turn", "adjacent card after the live deadline" and "Timed out overlay with a live turn". Each case checks that the card holds no text with the name of the live player.
- **R3.** The player of the live turn must never get a Timeout because a waiting screen shows on the card. Test: `apps/web/e2e/held-screen.e2e.ts`, case "the live player acts from the waiting screen". The turn time is 30 s. The test clicks the button of the waiting screen and then Shoot on the turn screen. The Shoot succeeds before the turn deadline.
- **R4.** The adjacent-gates card must keep its button "No move, next round". While a waiting screen shows and a turn waits, the console must show a countdown reminder of the live turn. Test: `apps/web/e2e/held-screen.e2e.ts`, case "adjacent card with a live turn".
- **R5.** The countdown reminder of R4 shows on the Next step line, not on the button and not elsewhere on the card. The button is a part of the card, so a reminder on it would break R2. Test: `apps/web/src/components/NextStepLine.test.ts`, case "a waiting screen with a live turn". `apps/web/e2e/held-screen.e2e.ts` checks the exact label "No move, next round".
- **R6.** The row of the player on turn in *Seated players* must show the countdown of the turn too. Test: `apps/web/e2e/held-screen.e2e.ts`, case "seat-row countdown". Exactly one row shows a countdown. After a Shoot, the countdown moves to the row of the next player on turn.
- **R7.** No waiting screen names the next player on turn. The "Timed out" overlay and the removal screen lose the line "Next on turn: <name>". The adjacent-gates card loses the text "The turn of the next player already runs on the chain." Test: `apps/web/e2e/held-screen.e2e.ts` and `apps/web/e2e/seat-trace.e2e.ts` check that no waiting screen holds the name of the next player.
- **R8.** The lag line stays on the card with its current text. It names no player and no time. Test: the existing lag-line criteria of `apps/web/e2e/seat-trace.e2e.ts` and `apps/web/e2e/card-wait.e2e.ts` pass unchanged.
- **R9.** While a waiting screen shows and a turn waits, this rule of the Next step line comes before each other rule. The line puts the live fact first: the player and the time left. The click follows. When more waiting screens follow the shown screen, the line also names their count and the button "Skip to now". Test: `apps/web/src/components/NextStepLine.test.ts`, cases "waiting screen before an expired turn", "live fact first" and "more screens wait". This work inverts the old case "an expired turn comes before the click of the card".
- **R10.** While rule R9 applies, the Next step line has a state style. The text has the foreground color, and the seconds use Geist Mono. At 10 s or less and after the turn deadline, the line has the mark ⚠. The line uses no orange, because orange marks only the primary action and the selected state. Test: `apps/web/e2e/held-screen.e2e.ts`, case "line style". The line shows ⚠ at 10 s and not at 11 s.
- **R11.** Three places show the countdown: the Next step line, the seat row and the turn screen. They read it from one source: the chain time and the turn deadline of one state. They show it in one format, "<s> s left". Test: `apps/web/e2e/held-screen.e2e.ts`, case "seat-row countdown". The value on the row equals the time readout of the turn screen.
- **R12.** `docs/specs/demo.md` states the lower bound of R3. A waiting screen leaves the live player enough time only when the turn time is more than the page lag plus about 5 s. In testnet mode, the 5 s choice of the Open a table form has a hint that states this bound. Test: `apps/web/e2e/testnet-sends.e2e.ts`, case "5 s turn time hint".
- **R13.** Each waiting screen marks itself as past (finding M10). Its header has the form "<name> · round <id> · <outcome>", with the outcome chip "no move", "timeout" or "seat removed", and no word "turn". A removal screen with no round has the header "<name> · seat removed". The avatar has an outline, and the card has a dashed border. Test: `apps/web/e2e/held-screen.e2e.ts`, case "waiting-screen header", for each of the 3 waiting screens.

**Pending state and reactions**

- **R14.** Pass and Shoot of the on-turn card keep their pending state and reaction with the round of their turn screen (finding M1). When the card shows a different screen before the result, the card shows neither. The result area of the row of the sending player shows the reaction, with "(card)" after the action name. Test: `apps/web/e2e/misuse-on-turn-card.e2e.ts`, case 16 with the new place of the reaction. Also the new case "card reaction after a turn change". In that case, the card of the next player has Pass and Shoot enabled and shows no reaction.
- **R15.** In testnet mode, an open with no lobby transaction must end (finding M2). 10 s after the expiry time of its message, the result line shows `R3 MessageExpired`, and the console enables the open button again. Test: `apps/web/e2e/testnet-sends.e2e.ts`, case "open with no lobby transaction", with a fake backend and a fake browser clock.
- **R16.** In testnet mode, each relay request has a time limit of 10 s (finding M3). After the limit, the request ends with `R2 BackendUnreachable`, and the next send of each player can go. Test: `apps/web/src/chain/testnet/sends.test.ts`, case "a relay with no answer", and `apps/web/e2e/testnet-sends.e2e.ts`, case "a hung relay blocks no other send".
- **R17.** In testnet mode, a Shoot or a Pass of the on-turn card can wait for its result. Then a second Shoot or Pass of the card for the same round gets `C6 StaleScreen`, and the console sends no second message (finding L4). Test: `apps/web/e2e/testnet-sends.e2e.ts`, case 16 in testnet mode. The fake backend receives one BOC.

**Connection and first load**

- **R18.** In testnet mode, a dropped WebSocket of a table must show on the table page (finding M4). The status bar shows "table live" or "⚠ table offline · last update <time>". The Next step line shows the drop before each other rule. Each countdown shows "≤ <s> s left" in the muted color until the next state message. Pass and Shoot stay enabled. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "table channel drop and reconnect".
- **R19.** The first load in testnet mode never shows a value that looks real before the console reads it (finding M5). The lobby count shows "reading the chain…" until the first lobby list. An empty list shows "No table on the chain. Open one with the form below." Each unread balance shows "—" with the hint "Reading the wallet…". A table page shows "Reading table <address>…" until the first state message of the table. "not ready" keeps its one meaning: a table of version 0.0.0. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "first load", with the fake backend held before its first message.
- **R20.** The page shows a start view before the script runs, and a failure view when the simulated chain does not start (finding M6). The failure view names the error and has the button "Reload". Test: `apps/web/e2e/smoke.e2e.ts`, cases "start view" and "start failure", with a start that the test makes fail through the test handle.

**Testnet texts**

- **R21.** In testnet mode, the fix text of `47 BalanceError` has no faucet step (finding M7). Test: `apps/web/src/game/error-texts.test.ts`, case "testnet fix texts name no faucet", for each code.
- **R22.** In testnet mode, the Next step line and the Timeout overlay never tell the tester to press the faucet (findings M8 and F4). They never tell the tester to wait while the Timeouts fail. The texts name the state "too low" or "Timeout failing" and the next step for that mode. Test: `apps/web/src/components/NextStepLine.test.ts`, cases "testnet too low" and "testnet Timeout failing". `apps/web/src/game/card-wait.test.ts` has the same two cases for the overlay.
- **R23.** In testnet mode, the hint of the time readout tells the tester that a message reaches the chain some seconds late (finding L6). So a Shoot or a Pass close to the turn deadline can get `1302 TurnExpired`. Test: `apps/web/e2e/testnet-sends.e2e.ts`, case "time readout hint".

**Controls with consequences**

- **R24.** "Clear keys" asks for a confirmation in the Test keys panel before it removes funded keys (finding M9). The confirmation offers "Export keys", "Clear the keys" and "Cancel", and the focus goes to "Cancel". With unreadable keys, one click clears. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "clear keys confirmation". After one click and Esc, `localStorage` still holds the 5 keys.
- **R25.** With unreadable test keys, the console disables each control that sends from a player wallet, also the open button (finding L5). The hint of each such control tells the tester to clear the keys. Test: `apps/web/e2e/testnet-sends.e2e.ts`, case "unreadable keys".

**Assistive technology and labels**

- **R26.** A screen reader reads each reaction and each new rule of the Next step line (findings L1 and F6). The focus does not move. The seconds of a countdown are a timer, and the screen reader does not read them each second. Test: `apps/web/e2e/reaction-layout.e2e.ts`, case "live regions". Each reaction area and the Next step line have `aria-live="polite"`. Each countdown value has `role="timer"`.
- **R27.** The hint of a disabled control shows on keyboard focus too, and a disabled control stays in the tab order (finding L2). The row on turn has a text label, not only a color (finding L3). Test: `apps/web/e2e/misuse-on-turn-card.e2e.ts`, case 18 with the keyboard. Also `apps/web/e2e/held-screen.e2e.ts`, case "seat-row countdown", reads the label "on turn".
- **R28.** The round history shows a player with no player name as a short address, with the full address in the hint (finding F5). So the Outcome column stays in view at 1280 × 800. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "unknown player in the round history".

**Final state-confusion review**

- **R29.** In testnet mode, a seated player whose key is not in this browser gets a row in *Seated players*. The row shows the short address, the player balance, the skip mark and the turn label, and no action. Each place that names that player shows the short address: the row, the seat ring, the card header and the Next step line. The on-turn card reads the player balance of that player from the state of the table. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "seated player with no key".
- **R30.** In testnet mode, the status bar of each page shows the console channel item: "backend live" or "⚠ backend offline · last update <time>". While the console channel is offline, the table list, the wallet balances and the maintainer values show in the muted color. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "console channel drop and reconnect".
- **R31.** In testnet mode, while the table channel is offline, each value from the state messages shows in the muted color, not only the countdowns. Rule 0 of the Next step line tells the tester that the turn, the balances and the Timeout state can be old. While a waiting screen shows, the line adds the rule 1 text after rule 0. Test: `apps/web/e2e/testnet-reads.e2e.ts`, case "table channel drop and reconnect".
- **R32.** The Open a table form keeps its field values across a page change. Its result line names the values of the sent open. Test: `apps/web/e2e/lobby.e2e.ts`, case "form values after a page change".

**Deposit, Withdraw and the seat ring**

- **R33.** Each player row shows both balances as plain text in one cell: "Wallet <n> DGS → Table <n> DGS". The row has two buttons, "Deposit" and "Withdraw", in one button group, in place of the two balance popovers. Both buttons open the same popover with a direction toggle: Deposit (wallet to table) and Withdraw (table to wallet). The popover has the button Max and the presets "1 blind" and "5 blinds". After the press of the submit button, the popover shows a confirming state until the result. Test: `apps/web/e2e/move-dgs.e2e.ts`, case "popover parts", and `apps/web/e2e/table-page.e2e.ts`, case "a table page shows the player rows with each action and the status bar".
- **R34.** For a seated player, the Withdraw of the Move DGS popover shows in the muted color with a hint, but the tester can still press it. The table then refuses it with `1500 SeatedWithdraw`, so the demo shows that the contract refuses it. Test: `apps/web/e2e/misuse-balance-popover.e2e.ts`, case 23. The control has no `aria-disabled`, its hint shows, and the reaction shows `1500 SeatedWithdraw`.
- **R35.** The seat ring keeps a fixed place for each seat. It never rotates to put the player on turn at the top. Test: `apps/web/e2e/table-page.e2e.ts`, case "seat ring keeps its places". Over 3 turns, each seat keeps its place on the ring.

**Simulated chain speed**

- **R36.** In simulated mode, the simulated chain makes a block every 0.4 s. Each message hop waits for the next block. After the last transaction of an action enters a block, the result of the action shows one block later (finality). The URL parameter `?blockMs=` sets the block interval. Automated tests use 0. Test: `apps/web/src/chain/simulated/blocks.test.ts`, cases "one hop per block" and "a Deposit takes more blocks than a Pass". Also `apps/web/e2e/block-time.e2e.ts`, cases "pending until the finality block" and "blockMs=0 keeps the result at once".

**Player TON balance**

- **R37.** Each player row shows the TON balance of the player wallet next to its DGS balances, so the tester can monitor it. Test: `apps/web/e2e/table-page.e2e.ts`, case "a player row shows the TON balance". The balance readout shows "TON <n>" before "Wallet <n> DGS", and `<n>` equals the TON balance of the player wallet that the test handle reads.

**Player row actions**

- **R38.** The player row has no Shoot and no Pass button. Its controls are only the Join or Leave button and the wallet status: the balance readout and the buttons Deposit and Withdraw of R33. Shoot and Pass stay on the on-turn card. Test: `apps/web/e2e/table-page.e2e.ts`, case "a table page shows the player rows with each action and the status bar". No player row holds a button with the name Shoot or Pass.
- **R39.** The player row has one dynamic button: Join for a player who is not seated, Leave for a seated player. Test: `apps/web/e2e/misuse-player-row.e2e.ts`, case 2. The row of a bench player shows Join and no Leave. After the result of the Join, the same button shows Leave, and the row shows no Join.

## Non-goals

- The one-command local demo. P2 holds it.
- Each change of a contract, of the backend or of the messages between them.
- Wallets of real players.
- Layouts for a phone width.
- The orange border of the Next step line, a proposal of the design review. Orange marks only the primary action and the selected state (*Visual style*). So R10 uses the foreground color and ⚠.
- A strip above the card with the live turn, a proposal of the design review. The review itself holds it until a test with a person shows the need. It would be a fourth place for one value.
- "Next on turn: <name>" on each waiting screen, a proposal of the design review. R7 removes this line, because it names a different player on the card.

## Supersedes

- None.
