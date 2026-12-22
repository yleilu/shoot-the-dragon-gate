---
title: P5 — Stop chain reads for idle browser tabs
created: 2026-12-23T01:54:54+08:00
tags:
  - prd
  - shoot-the-dragon-gate
type: prd
status: draft
---

# P5 — Stop chain reads for idle browser tabs

## Purpose

On 2026-12-22, the deployed backend went above the Durable Objects free-tier limit of 100,000 rows written per day. After that, each request failed with the error "Exceeded allowed rows written in Durable Objects free tier.". Each console channel and each table channel closed, and the console showed "⚠ backend offline".

The cause is the read schedule. A table object reads the chain about every 2 s while a browser of the table is connected. The console object reads about every 5 s while a console channel is open. Each read sets an alarm, and each `setAlarm` writes 1 row. Browser tabs stayed open overnight with no user, so their WebSockets stayed open and the reads continued. One table object at one read every 2 s writes 43,200 rows per day (`docs/knowledge/cloudflare-workers-free-plan.md`).

This work stops the periodic reads while no user looks at the console. An open tab with no user must cost the backend no more than a closed tab.

The read schedule of today is in `docs/specs/architecture.md`, *Chain reads* and *Console object*.

## Requirements

- **R1.** A browser connection must count as idle in two cases. The first case: its tab is hidden (`document.visibilityState` is `hidden`). The second case: the page got no pointer input and no keyboard input for 5 minutes. The connection must count as active again when the tab is visible and the page gets pointer or keyboard input.
- **R2.** The browser must report active or idle on each of its channels: the table channel and the console channel. It must report each time the state of that connection changes.
- **R3.** The table object must count only active connections. With no active connection, it must do no periodic read, the same as with no connection today.
- **R4.** The console object must follow the same rule as R3. With no active console channel, it must do no periodic read, the same as with no open console channel today.
- **R5.** With no active connection, the table object must still do the reads that it needs near a turn deadline. So the maintainer can send the Timeout (principle 9). It must also still do its searches while an in-flight marker exists or a relayed message waits.
- **R6.** When a connection becomes active again, its object must start its periodic reads again at once, and the browser must get a fresh state. The console must never show old data as live.
- **R7.** Goal: the deployed backend must stay within the free-plan limit of 100,000 rows written per day while browser tabs stay open and idle.
- **R8.** *(proposed)* The idle time of 5 minutes is one named constant in the web code. A test can set a shorter value. The constant has no URL parameter.
- **R9.** *(proposed)* The activity report is a new message from the browser to the backend. It uses the existing WebSocket of each channel. The browser sends its current state at once after each open of a channel. A connection counts as active from its open until it reports idle.
- **R10.** *(proposed)* The table object and the console object keep the active or idle state of each WebSocket in the attachment of that WebSocket. So the state stays correct after the object hibernates.
- **R11.** *(proposed)* An idle connection stays open. The object still sends a state message or a console message to it after each read that R5 allows.
- **R12.** *(proposed)* In testnet mode, while a channel of the page is idle, the status bar shows its channel item as paused. This text replaces "table live" or "backend live":
  - "table paused (tab idle) · last update <time>"
  - "backend paused (tab idle) · last update <time>"

  The values from that channel show in the muted color, the same as for an offline channel (`docs/specs/demo.md`, *Old values*). The item and the muted color stay until the first state message or console message after the connection becomes active again.
- **R13.** *(proposed)* `docs/specs/architecture.md` states R1 to R6 and R9 to R11: *Chain reads*, *Console object*, *Backend messages* and the capacity text of *Backend platform*. `docs/specs/demo.md` states R12 in *Status bar*. `docs/knowledge/cloudflare-workers-free-plan.md` gets no synthesis (one topic per note).
- **R14.** *(proposed)* A backend test in workerd uses the fake TON HTTP API and the fake clock. It opens one table WebSocket with no pending turn deadline, then sends an idle report. Pass: after the current read, the table object makes no read for 10 minutes of fake time, and sets no alarm. Then the test sends an active report. Pass: the table object reads at once and sends one state message. Command: `bun run backend:test -- idle-reads`. File: `apps/backend/test/idle-reads.test.ts`.
- **R15.** *(proposed)* The same backend test file covers these cases. Each case passes or fails on the reads of the fake TON HTTP API and on the alarm time:
  1. An idle table WebSocket with a pending turn deadline: the table object sets its alarm to the turn deadline plus the alarm margin. Then it sends the Timeout.
  2. An idle table WebSocket with an in-flight marker: the table object searches every 3 s until the marker ends.
  3. An idle table WebSocket with a relayed message that waits: the table object searches every 3 s until the search ends.
  4. Two table WebSockets, one active and one idle: the table object reads about every 2 s. When the active one closes, the reads stop.
  5. One console channel that reports idle: the console object makes no read and sets no alarm. An active report gives one read at once and one console message.
- **R16.** *(proposed)* An automated browser test checks the browser side. It runs in testnet mode with a fake backend and a fake page clock. File: `apps/web/e2e/testnet-idle.e2e.ts`. Command: `cd apps/web && bunx playwright test e2e/testnet-idle.e2e.ts`. Each step passes or fails on two things: the messages that the fake backend gets, and the status bar text.
  1. The test hides the tab. The fake backend gets one idle report on each channel. The status bar shows both paused items.
  2. The test shows the tab and moves the pointer. The fake backend gets one active report on each channel. The paused items stay until the next state message and the next console message. Then the bar shows "table live" and "backend live".
  3. The page gets no input for 5 minutes of page time. The fake backend gets one idle report on each channel.
  4. The test presses a key. The fake backend gets one active report on each channel.
- **R17.** *(proposed)* After the deploy, the operator leaves the lobby page and one table page open and idle for one night. Pass: the Durable Objects rows written of that UTC day stay below 50,000 in the Cloudflare dashboard, and no request fails with the rows-written error. This check needs a human step, so `docs/specs/architecture.md` lists it as an exception (principle 8).

## Non-goals

- No change to a smart contract: GameLobby, GameTable and the jetton contracts.
- No change to the shape of the state message or of the console message from the backend to the browser.
- No change to the read rate of an active connection. A table object reads about every 2 s. The console object reads about every 5 s.
- No move to a paid Cloudflare plan.
- No change to simulated mode. Simulated mode has no backend.

## Supersedes

None.

## Open questions

- R1 needs both a visible tab and input before a connection is active again. A user who comes back to a tab and only watches it sees paused data until the first input. Is a visible tab alone enough to make the connection active?
- Which input counts for R1: pointer move, pointer down, wheel scroll, touch and key down? Or only pointer down and key down?
- A tab that loaded the old web code before the deploy never sends an activity report. With R9, it counts as active, so it keeps the reads of today until the user reloads or closes it. Is that acceptable, or must a connection with no report count as idle after a time?
- R17 uses a limit of 50,000 rows, half of the free-plan limit, as a margin. Is that margin correct, or must the check use a different value?
- Can a command read the rows written of one day from the Cloudflare GraphQL Analytics API, so that R17 needs no human step? This needs research before the spec states it.
- A Timeout loop on an idle table continues until the contract removes each idle seat (2 Timeouts in a row). Is this cost acceptable, or must the table object stop that loop too? Principle 9 requires the Timeout, so a stop needs a principle decision.
