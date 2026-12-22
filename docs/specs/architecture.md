---
title: Architecture
created: 2026-12-18T22:12:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/contracts/lobby]]"
  - "[[docs/specs/contracts/table]]"
  - "[[docs/specs/contracts/jetton]]"
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/gameplay/table-flow]]"
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/versioning]]"
---

# Architecture

## Requirements

### Purpose
This spec sets how the system splits the work between the contracts, the backend and later clients, and where the trust boundary is.

### Intent
1. The contracts must decide every game result and every balance change. The backend decides only when a message is sent. A prediction of the backend decides nothing and needs no change to a contract. The contract accepts an action only before the turn deadline. Only the contract removes a seat. The backend only sends the trigger. Only the backend computes a prediction. A client shows the prediction of the state message and computes no prediction of its own. So each browser of a table shows the same prediction.
2. The maintainer must be one authenticated address that the operator controls. The backend uses it, and it pays the gas of each Timeout.
3. When the backend stops, the game may pause. A pause must never change a balance or a game result. The README must state this risk under `## Known risks`.
4. Clients (the backend and a later web page) must read the game state from the events and the getters of the contracts. The backend must send a prediction only as a separate field of the state message, next to the confirmed table copy. The confirmed copy must never hold a predicted value.
5. The backend must send a prediction to the browsers of the table when it sends a Timeout. It must also send one when it relays a Pass of the player on turn or a Leave of a seated player. The backend must not wait for the chain to confirm the message. This applies to each Timeout, not only to the second Timeout in a row.
6. A prediction must hold only values that the table copy of the backend gives before the draw: the round end, the timeout count, a seat removal, the pot check, the next player, a short-turn skip or removal, the blind charge and a turn of none. A prediction must never hold gate cards, a hit card, an outcome of a draw, a turn deadline or a new round id.
7. The backend must not predict a Join. A relayed Join makes no prediction of its own.
8. The backend must never predict a Shoot: no hit card, no outcome, no money change and no turn pass.
9. A prediction must use the same table rules as the contract, on the same input, and must give the same output. So a prediction differs from the chain only when its message fails, or when a different message changes the input first.
10. The backend must fold each relayed Leave and each relayed Join into the current prediction at once. So the predicted next player follows the seat order.
11. The backend must remove a prediction in three cases: the chain confirms its message, the message fails, or the confirmed state shows that the message cannot apply. Each state message must give each removed prediction with its outcome and the reason of a rollback. So each browser of the table reverts the same prediction for the same reason.
12. Predictions must apply only in testnet mode and in the local demo of `demo.md`. Simulated mode makes no prediction.
13. While browser tabs stay open with no user, the deployed backend must stay within the free-plan limit of 100,000 Durable Object rows written each day. An idle browser connection must cost the backend no more than a closed one. So no table object and no console object makes a periodic read for it. A connection is idle while its tab is hidden, or while its visible page gets no input for 5 minutes. A connection that sends no activity report within 30 s of its open counts as idle. The reads that a Timeout needs continue on an idle table (principle 9).

### Mandated mechanism
- **MM1.** The backend computes each prediction with one implementation of the turn pass, the seat removal and the pot check. A differential test on the sandbox compares each prediction with the result of the contract, in the same way as `apps/web/src/chain/simulated/table-fold-differential.test.ts` — serves intent 9.

## Design

### Terms

- **Operator:** the person or the team that deploys the system and runs the backend.
- **Maintainer:** one authenticated address that the operator controls. A table stores it. The term has the same meaning in `gameplay/round.md`.
- **Backend:** the off-chain program of the operator that sends each Timeout from the maintainer address.
- **Client:** an off-chain program that reads the game state. The backend is a client. A later web page is a client.
- **Safety:** each game result and each balance change is correct.
- **Liveness:** the game continues when a player does not act.
- **Timeout:** the message of the maintainer that ends the turn of the player on turn after the turn time expires (see `gameplay/round.md`).
- **Round id:** a number that GameTable stores for the current round. A Timeout holds it (see `contracts/table.md`).
- **Block time:** the time of the latest block that the backend read from the chain. The backend never uses its own clock as the on-chain time.
- **Logical time (`lt`):** the logical time of a TON transaction. It sets the order of the transactions of one account.
- **Table object:** the Durable Object of the backend for one GameTable.
- **Wallet object:** the Durable Object of the backend for the maintainer wallet.
- **Upkeep interface:** the Timeout message, the getter and the event of GameTable that give the player on turn, the turn deadline and the round id, and the version getter `get_version` (see `versioning.md`).
- **In-flight marker:** a record in the storage of a table object for a Timeout that the backend sent and did not see on-chain yet.
- **TON HTTP API:** the toncenter API (v2 or v3) for TON testnet. The backend reads the chain and sends each message through it.
- **Expiry time:** the `valid_until` time of a message of the maintainer wallet. After this time, the maintainer wallet rejects the message.
- **Re-check time:** 7 s after the expiry time of a Timeout in flight. After it, the table object decides whether to send the Timeout again (see *In-flight marker*).
- **Block lag:** the clock of the table object minus the block time that it reads when its alarm fires.
- **Relay:** the part of the backend that sends a signed message of a test player wallet of the console to the chain (see *Player message relay*).
- **State message:** a message that a table object sends to each browser of the table through a WebSocket (see *State message*).
- **Maintainer field:** the part of a state message that gives the Timeout values of one table: the last Timeout to that table and the state Timeout failing (see *State message*).
- **Console object:** the Durable Object of the backend that reads the lobby data, the wallet data and the maintainer status for the testnet console (see *Console object*).
- **Console channel:** the WebSocket from a browser of the testnet console to the console object.
- **Console message:** a message that the console object sends to each browser through the console channel (see *Console object*).
- **Activity report:** a message from a browser to the backend on a table WebSocket or on a console channel. It gives the state of that connection: active or idle (see *Idle connections*).
- **Idle connection:** a table WebSocket or a console channel whose last activity report gives idle. A connection that sent no activity report within 30 s of its open is also idle (see *Idle connections*).
- **Active connection:** a table WebSocket or a console channel that is open and not idle.
- **Failed Timeout:** a Timeout that reached the table, whose transaction in the table failed with an exit code. It changed nothing (principle 6).
- **Refused transaction:** a transaction of a table that failed with an exit code, whose sender is not the maintainer wallet and not GameLobby. The backend cannot tell a player wallet from a different sender. So a failed message from a different contract, for example a jetton wallet, is also a refused transaction. Also, the relay sends messages for a table. A failed transaction on the trace of such a message is also a refused transaction of the table (see *Chain reads*, time 2). An example is a jetton wallet of a player that refuses a Deposit with 47 before the table gets a message. It changed nothing (principle 6).
- **Recent events:** the last 50 events of a table that its table object folded (see *State message*).
- **Confirmed copy:** the copy of the table state that the table object folds from the events of the chain (see *Table object*).
- **Predicted message:** a Timeout that the backend sent, or a Pass or a Leave that the relay sent. The table object did not find its transaction of the table yet (see *Predictions*).
- **Prediction:** the predicted copy and the list of predicted messages that the table object sends next to the confirmed copy (see *Predictions*).
- **Predicted copy:** the confirmed copy after the table object applies each predicted message to it, up to the draw.
- **Removed prediction:** a predicted message that the table object removed, with its outcome, confirmed or rolled back, and the reason of a rollback (see *Predictions*).

### Components

Serves intents 1, 2 and 4.

| Component | Does | Never does |
|---|---|---|
| GameLobby | Deploys GameTable contracts (see `contracts/lobby.md`). | Holds a player jetton. |
| GameTable | Keeps the seats, the balances, the pot and the turn. Runs every check of every message. Decides every game result and every balance change. Checks the time and keeps the timeout count of each Timeout. | Trusts a value that a message gives for a result, a balance or a seat list. |
| Table jetton | Moves jettons between wallets for a deposit and a withdraw (see `contracts/jetton.md`). | Moves money inside a table. |
| Backend | Reads the state of each table. Sends a Timeout from the maintainer address when the turn time of a table expires, also for an out-of-date table (see `versioning.md`). Pays the gas of each Timeout. Sends the state of a table to the browsers. Relays each signed message of a test player wallet of the console to the chain (see *Player message relay*). Sends the lobby data, the wallet data and the maintainer status to the testnet console (see *Console object*). For an out-of-date table, it stops each service other than the Timeout. Sends a prediction of each Timeout, each relayed Pass and each relayed Leave to the browsers (see *Predictions*). | Decides a game result or a balance. Holds the key of a player. Signs or changes a message of a player. Puts a predicted value in the confirmed copy. |
| Later web page | Reads the state of each table. Lets a player sign and send the messages of that player. | Decides a game result or a balance. |

The contracts own each rule. The backend and the web page own no rule.

### Trust boundary

Serves intents 1, 2 and 3, and principles 1 and 9.

Safety is on-chain. Liveness is off-chain.

- **On-chain (safety):** GameTable runs each check. A message that fails a check changes nothing (principle 6). This also applies to each message of the maintainer.
- **Off-chain (liveness):** the backend chooses only when to send a Timeout. The table checks the sender, the round id and the time, and counts the timeouts on-chain. So the maintainer can only end a turn that the rules let it end.

A wrong or hostile backend can do these things only:

- Send no Timeout. The game pauses (see *Backend stop*).
- Send a Timeout before the turn time expires. The table rejects it, and it changes nothing.
- Send a Timeout with a round id that is not the current round id, for example a late copy of an earlier Timeout. The table rejects it, and it changes nothing.
- Send a Timeout as soon as the turn time expires. The rules allow this.

The maintainer key cannot move a jetton of a player, change a balance or change a game result.

### Timeout flow

Serves intents 1, 2 and 4, and `gameplay/round.md` intent 6.

1. A turn starts. GameTable stores the turn deadline and the round id (see `gameplay/round.md` and `contracts/table.md`).
2. The backend reads the player on turn, the turn deadline and the round id of the table from the upkeep event or the upkeep getter of GameTable.
3. The table object sets its alarm to the turn deadline plus the alarm margin (see *Timeout scheduling*). When the alarm fires, the table object reads the block time. When the block time is at or after the turn deadline and the round did not change, the backend sends a Timeout from the maintainer address. The Timeout holds that round id. The maintainer address attaches the TON for the gas.
4. GameTable checks that the sender is the maintainer. GameTable checks the round id of the Timeout against the current round id. GameTable checks the on-chain time against the turn deadline.
5. When a check fails, the Timeout changes nothing (principle 6). For example, the player sent a Shoot first.
6. When all checks pass, GameTable applies the effect of a Pass and adds 1 to the timeout count of the player. At a count of 2, GameTable also removes the seat (see `gameplay/round.md`).
7. The turn moves to the next player. GameTable stores the new turn deadline, and the flow starts again at step 2.

GameTable pays no gas of a Timeout from its own TON balance. A Timeout with too little TON for its gas fails.

The backend runs this flow for a table of each version, also for an out-of-date table. The flow uses only the upkeep interface. The upkeep interface never changes across versions, and a CI check holds it (see `versioning.md`, *Timeout across versions* and *CI check*).

### Backend stop

Serves intent 3.

When the backend stops, no Timeout arrives. The backend stops, for example, when the free plan reaches a daily limit. Then the backend stays stopped until 00:00 UTC. These effects follow:

- The turn of a player who does not act does not end. The game of that table pauses.
- No balance, no pot and no game result changes because of the pause.
- Each player can still send each message that needs no maintainer. A seated player who is not on turn can send Leave. A player with no seat can send Withdraw (see `gameplay/money.md`).
- When the backend starts again, it reads the state, and step 2 of the Timeout flow continues.

The testnet console sends each player message through the relay (see *Player message relay*). So while the backend stops, the testnet console cannot send a player message. A player can still send each message from a different TON client. While the backend stops, the console channel also sends no console message, so the testnet console shows the maintainer state lost contact (`demo.md`, *Maintainer status*).

The backend also sends no Timeout for a table whose pending turn deadline it does not know (see *Chain reads*). The game of that table pauses in the same way.

The README has a heading `## Known risks`. The text under that heading states this risk and the fix for a production version (principle 7). The fix: run the maintainer on a plan with no daily limit. Add a second backend instance as a standby, and an alert for a missed Timeout.

### Client reads

Serves intent 4.

Each client reads the game state only from the events and the getters of the contracts. `contracts/table.md` sets each event and each getter.

A client can keep a copy of the state, for example in a database. The contracts stay the source of the state. When a copy and the contract state differ, the contract state is correct.

A prediction is not a copy of the state. The confirmed copy never holds a predicted value. A prediction decides nothing, and the confirmed state always replaces it (see *Predictions*).

### Backend platform

Serves intents 2, 3, 4 and 13.

The backend runs on Cloudflare Workers, on the free plan. The free plan has these limits, and the operator accepts them:

- Durable Object alarms have no documented precision. A Timeout can arrive some seconds after the turn deadline. The rules allow a late Timeout.
- When the free plan reaches a daily limit, the backend stops until 00:00 UTC. The game pauses (see *Backend stop*).
- The free plan documents no CPU limit for a Durable Object.

**Capacity.** The Durable Object duration limit of the free plan binds first. It is 13,000 GB-s each day, and the free plan bills 128 MB for each active Durable Object. A table object that reads the chain about every 2 s never sleeps. The console object that reads about every 5 s never sleeps either. In a full day, one such object uses about 10,800 GB-s. So the free plan gives about 29 object-hours each day. A demo with the console in use and 1 table with an active connection uses 2 objects, so it can run about 14 hours each day. With 2 such tables, it can run about 9 hours each day. A table object with no active connection uses duration only for its reads at the times 2 to 4 of *Chain reads*. The console object with no active console channel uses no duration.

**Rows written.** The free plan allows 100,000 rows written each day for all Durable Objects together. Each `setAlarm` writes 1 row, and each storage write writes at least 1 row. So a table object that reads about every 2 s writes at least 43,200 rows in a full day. The console object that reads about every 5 s writes at least 17,280. Over the limit, each request to a Durable Object fails until 00:00 UTC (see *Backend stop*). An idle connection gets no periodic read (see *Idle connections*). So a tab that stays open with no user writes no more rows than a closed tab (intent 13).

The backend has these parts:

- One Worker. It sends each browser request for a table to the table object of that table. It sends each request for the console channel to the console object.
- One table object for each GameTable. It is a Durable Object with SQLite storage. The Worker finds it by the address of the table.
- One wallet object for the maintainer wallet. It is a Durable Object.
- One console object. It is a Durable Object.

The backend uses no Postgres or Supabase database, no global block watcher and no lock between processes. A Durable Object runs one request at a time, so one table object needs no lock. The seats and the deadlines are on-chain, so the backend keeps no other source of them.

### Local run

Serves intents 2, 3 and 4.

The backend also runs on the local machine, in workerd through `cf dev --mode fullstack`. The full-stack test and the local demo of `demo.md` use this run.

- The backend reads its bindings from `apps/backend/.env.fullstack`. The toncenter adapter of `packages/sandbox-toncenter` writes that file when it starts.
- The TON HTTP API is the toncenter adapter in front of a `@ton/sandbox` chain. The chain time of that chain follows the wall clock at each request.
- The maintainer key is the maintainer key of the fixed test keys (`demo.md`, *Terms*). It holds no real funds.
- Each start begins with empty Durable Object storage.
- The free-plan limits of *Backend platform* do not apply to the local run.

### TON HTTP API

Serves intents 2 and 4.

- The backend uses toncenter for TON testnet. It uses API v2 or API v3 for each call, as the call needs.
- The backend sends an API key with each call. With a key of the free toncenter plan, toncenter allows 10 requests each second for each network. With no key, it allows 1 request each second.
- The backend stores the API key as a Workers secret. The command `cf workers secrets update <name>` sets the secret. The key is never in the repo.

**Request rate.** This is an estimate, not a measured value. It counts each request to the TON HTTP API at its highest rate:

| Source | Requests | Rate |
|---|---|---|
| Table object, read every 2 s with an active connection | The account of the table and the block time: 2. The new transactions, when the last `lt` changed: 1. Total up to 3 | 1.5 each second |
| Table object, fee prices | Config parameters 21 and 25: 2, at most one time each 60 s | 0.03 each second |
| Table object, search every 3 s for a Timeout in flight or a relayed message | 1 for each search | 0.33 each second for each message |
| Console object, read every 5 s with an active console channel | One batched read of the accounts of the maintainer wallet and GameLobby, one batched read of the test player wallets, one batched read of their jetton wallets, and the block time: 4. The new transactions of GameLobby, when its last `lt` changed: 1. Total up to 5 | 1 each second |
| Console object, fee prices | 2, at most one time each 60 s | 0.03 each second |
| Wallet object, each Timeout | The seqno of the maintainer wallet: 1, and 1 more each 1 s while the message before it waits (see *Wallet object*). The send: 1 | 2 or more for each Timeout |

The console object reads the wallets of all open console channels in the same batched reads. So a further open console channel adds no request to the read.

These reads do not repeat at a fixed rate, so the table does not hold them:

- **Worker, each connect of a table WebSocket:** `get_version()` of the table: 1. For a table that is not ready, also the block time and the fee prices: 3 (see *Backend messages*).
- **Table object, first start:** `get_version()`: 1. For a ready table, also `get_config()`: 1, and the getters of the table copy between two reads of the account of the table: 6. When the `lt` of the account moves during the getters, the table object reads them again, up to 3 times (see *Table object*).
- **Console object, first start:** the lobby table list: 1 request for the account of GameLobby, 1 request for `get_next_table_index()` and 2 requests for each table index (see *Console object*).
- **Console object, each new test player wallet:** the address of its jetton wallet, from the getter of the jetton master: 1.
- **Console object, each bounced deploy:** the trace of the bounce, for the exit code of the failed transaction of the table: 1 for each lookup, up to 12 lookups (see *Console object*).
- **A failed getter of the lobby table list:** the account of the address of that getter: 1. When the address has no active account with code, the address holds no contract of this game.
- **Relay, one time for each wallet or target:** the account of a player wallet, for the code check: 1. The address of the jetton wallet of a player wallet, for a deposit: 1. The check of a target that is not in the cache: 3 (see *Player message relay*). After a check, the cache holds the result, so a later message needs no check request.
- **Relay send:** 1 for each relayed message.

Only the console object reads the maintainer balance (see *State message*). The Timeout count comes from the wallet object, so it needs no request (see *Wallet object*).

The demo has 2 tables with an active connection, the console object, one Timeout in flight on each table and one relayed message. For it, the estimate is about 2 × 1.5 + 1 + 3 × 0.03 + 3 × 0.33 = about 5.1 requests each second. This is less than the limit of 10 requests each second.

A first start can make a short burst above 10 requests in one second. For example, the first connect of the console makes about 38 requests. The backend accepts this burst. The retry of **Rate limit answer** below covers it.

**Request budget.** Each table object has a budget of 2 requests in each 1 s step. The console object has a budget of 4 requests in each 1 s step. The budget counts each request of its object. Only the paced requests wait for the budget. A table object paces its fee prices and its searches (*Chain reads*, times 2 and 4). The console object paces its fee prices. When the budget of a step is spent, the object sends a paced request in a later step. The backend does not pace the reads of a first start.

**Rate limit answer.** When the TON HTTP API answers a request with HTTP 429, the backend sends the same request again after a wait. The backend tries again at most 4 times, after waits of 1 s, 2 s, 4 s and 8 s. So a request gets at most 5 tries in about 15 s. When the fifth try also gets 429, the request fails with that error. The deadline of the caller stops the tries earlier when it comes first, for example the expiry time of a message. A step of a flow starts only after the step before it succeeded or failed.

**Failed reads.** A failed read at the first start and a failed periodic read have different results:

- **First start of a table object:** the table object needs these reads: the table state, `get_config()` and `get_version()`. When one of them still fails after its tries, the first load fails. The table object stores no part of the state, and the backend closes the table WebSocket with 4001 `readFailed` (see *Backend messages*).
- **First read of the console object:** when the first read for a console channel fails, the console object closes that channel with 4001 `readFailed`. The console shows the maintainer state lost contact (`demo.md`, *Maintainer status*).
- **Periodic read:** when a read after the first start fails, the WebSocket or the console channel stays open. The object tries the read again at its next read time.

### Table object

Serves intents 1, 3 and 4.

The table object keeps a copy of the state of one table in its storage:

- The table object folds the events of the table in the order of their `lt`.
- It stores the last applied `lt`. This value only increases.
- It ignores a transaction with an `lt` at or below the last applied `lt`. So a transaction that it reads two times changes the state one time only.
- At its first start, it reads the state from the getters of GameTable. Then it folds the events after that state.

The table object sends the state to each browser of the table through a WebSocket. It uses WebSocket Hibernation, so the table object can leave memory while the WebSockets stay open. It keeps the state of each WebSocket, active or idle, in the attachment of that WebSocket (see *Idle connections*).

The copy is not the source of the state (see *Client reads*).

### Chain reads

Serves intents 4 and 13, and principle 9.

A read of the chain has two steps:

1. The table object reads the account of the table through the TON HTTP API, for example its last `lt` and hash.
2. When the last `lt` changed, the table object reads the new transactions and folds their events.

The table object reads the chain at these times only:

1. **Active connection:** while at least one active connection of the table exists (see *Idle connections*), about every 2 s. After each read, it sends a state message to each browser of the table, active or idle.
2. **Relay:** each time the relay sends a message for an open table that the backend knows (see *Player message relay*, step 5), the relay wakes the table object with the hash and the expiry time of the message. Every 3 s, the table object then looks for the transaction of the table in the trace of that message. It finds the trace by the hash of the message. It also checks each other transaction on that trace. When a transaction on the trace failed, the table object adds a refused transaction to its list (see *State message*). That refused transaction holds the exit code of the failed transaction and the hash of the message. The end time of the search is 7 s after the expiry time. So the last lookup and its state message come before the console shows `R3 MessageExpired`, 10 s after the expiry time (`demo.md`, *Reactions*). The table object stops at the first of these: the transaction of the table, a failed transaction on the trace, or the end time. At the end time, it does one last lookup. So it finds a message that reached the chain just before its expiry time (`demo.md`, *Reactions*). Then it reads the chain one time.
3. **Turn deadline:** when the alarm of a pending turn deadline fires (see *Timeout scheduling*).
4. **Timeout in flight:** every 3 s while an in-flight marker exists (see *In-flight marker*). After the Timeout, the table object reads the new turn deadline.

While no active connection of the table exists, the table object does no periodic read. The one exception is the search every 3 s while an in-flight marker exists or a relayed message waits (times 2 and 4). No active connection means that no browser is connected, or that each connected browser is idle. An idle table keeps the reads of times 2, 3 and 4. It keeps them also while the Timeouts continue until the contract removes each idle seat (principle 9). Each read sends a state message to each browser of the table, also to each idle one. After each read, the table object sets its alarm:

- When a turn deadline is pending, it sets the alarm to the turn deadline plus the alarm margin.
- When no turn deadline is pending, no active connection exists, no in-flight marker exists and no relayed message waits, it sets no alarm.

The table object uses one alarm for the reads, the searches, the in-flight checks and the Timeout. It sets the alarm to the earliest of these times.

The backend keeps no stream open and has no global block watcher. So the table object knows only the turn deadlines that a read found. When the copy of the table object has no pending turn deadline, a message that reaches the chain without the relay is found only at the next relay for the table or the next active connection. Until then, the backend sends no Timeout for that table (see *Backend stop*).

### Timeout scheduling

Serves intents 1, 2 and 3, and principle 9.

1. The table object sets its alarm to the turn deadline plus the alarm margin.
2. When the alarm fires, the table object reads the block time from the chain. It does not use its own clock.
3. When the block time is before the turn deadline, the table object sends no Timeout. It sets the alarm again.
4. Else, when the round did not change, the table object asks the wallet object to send a Timeout. The Timeout holds the current round id.
5. When the round changed, the table object sends nothing.

**Failed Timeouts.** The table object counts the failed Timeouts of the current round id:

1. When the table object finds a failed Timeout for the current round id, it adds 1 to the count and keeps the exit code.
2. After 3 failed Timeouts for the same round id, the table object sends no further Timeout for that round id. The maintainer field of its state messages then shows the state Timeout failing, with the exit code of the last failed Timeout (see *State message*).
3. When the round id changes, the count goes back to 0, and the table object sends a Timeout again at the next turn deadline.

So a Timeout that the table always rejects, for example because of a fee change, costs at most 3 fees for each round.
GameTable checks the deadline on-chain. So a Timeout that arrives early fails on-chain and changes nothing. It costs only a fee.

### In-flight marker

Serves intents 2 and 3, and principle 9.

The table object writes one in-flight marker for each Timeout that it sends. The marker holds these values:

- The hash or the BOC of the message.
- The round id.
- The seqno of the message.
- The send time.
- The re-check time: 7 s after the expiry time of the message.

The table object uses the marker as follows:

1. Before a send, the table object reads the marker. When a marker for the current round id exists and its re-check time is in the future, the table object sends nothing.
2. Until the re-check time, the table object looks every 3 s for the transaction of the table in the trace of the message. At the re-check time, it does one last lookup. So it finds a Timeout that reached the chain just before its expiry time, and that Timeout becomes confirmed. It finds the trace by the hash of the message. When it finds that transaction, it removes the marker. When the transaction succeeded, the state of the last Timeout becomes confirmed (see *State message*). Then the table object reads the chain. When that read finds a failed Timeout, *Failed Timeouts* of *Timeout scheduling* applies.
3. After the re-check time, the table object reads the round from the chain. When the round changed, it removes the marker.
4. When the round did not change, the table object reads the seqno of the maintainer wallet. When the seqno advanced past the seqno of the message, the message reached the chain. The table object removes the marker and runs *Timeout scheduling* again. The state of the last Timeout stays sent, because the table object did not find the transaction of the table.
5. When the round did not change and the seqno did not advance, the message is lost. The table object asks the wallet object to sign the Timeout again, with the current seqno and a new expiry time. It writes a new marker.

The search for the message stops at the re-check time. So a lost message never blocks a new send. The table object signs a Timeout again only after the re-check time, so after the expiry time passed. So the first message can never arrive after the second one is signed. A Timeout that the table object sends two times is still safe. The second Timeout fails the round id check and changes nothing.

### Wallet object

Serves intent 2.

The wallet object sends each message of the maintainer wallet, one at a time. So two tables never use the same seqno.

1. The wallet object reads the seqno of the maintainer wallet from the chain.
2. It signs one message with that seqno and an expiry time 60 s after the signing, and sends it.
3. It sends the next message only after the chain seqno increases or the expiry time passes.

After the expiry time, a lost message can never arrive. So the wallet object can use that seqno again with no risk.

The wallet object keeps the Timeout count of the maintainer wallet: the number of Timeouts that it sent, for all tables. It also keeps the last Timeout that it sent, with its table. It gives these values to the console object for its console messages. So the count needs no request to the TON HTTP API. Each table object keeps the last Timeout to its own table for its state messages.

### Maintainer key

Serves intent 2.

- The backend stores the ed25519 secret key of the maintainer wallet as a Workers secret. It stores the key, not the mnemonic.
- The command `cf workers secrets update <name>` sets the secret.
- The maintainer wallet holds only a small TON balance.
- The TON libraries need `globalThis.window = globalThis` at the entry of the Worker. A measurement in workerd shows this.

### Latency stats

Serves intents 2 and 3.

The table object measures one value: the block lag (see *Terms*). Each time the alarm fires, the table object keeps one sample of the block lag. The block lag drives one computed value, the alarm margin:

- Until 20 samples exist, the alarm margin is the default margin of 1.5 s.
- After 20 samples exist, the alarm margin is the 95th percentile of the block lag of the samples plus 0.5 s.

The re-check time does not follow the samples. It is always 7 s after the expiry time of the message: 67 s after the signing. So each computed time is a finite number, also before the first sample exists.

Reasons for the values:

- On TON testnet, a block comes about every 0.45 s, and a block becomes final after about 1 to 2 s. GameTable checks the turn deadline against the block time. The default margin of 1.5 s covers this delay.
- Durable Object alarms have no documented precision. So the margin is measured, not fixed.
- The TON wallet documentation names an expiry of 60 s for most uses. It is wide enough for a clock difference and a delay of the TON HTTP API.
- With fewer than 20 samples, a 95th percentile is not useful.

### Browser countdown

Serves intent 4.

The browser shows the countdown from the on-chain turn deadline. With each state message, the backend sends the turn deadline and its current block time (see *State message*). The browser computes the offset of its own clock from that block time. The browser does not count down from its own clock alone.

### State message

Serves intents 2, 4, 5 and 11, and `demo.md` intents 3, 6, 7 and 8.

Each state message holds these values:

- The copy of the table state: the seats, the balances, the pot, the round id, the player on turn and the turn deadline.
- The config of the table: the values of `get_config()`. The table object reads it one time, at its first start, when the table is ready. The config never changes after that. The config is null while the table is not ready, and for an out-of-date table.
- The version of the table: MAJOR, MINOR and PATCH of `get_version()`. The table object reads it at its first start. The version is null while the table is not ready. An out-of-date table keeps its version, and its config is null.
- The block time of the last read.
- The fee prices of the basechain: config parameters 21 and 25 of the chain. The console computes the minimum TON of each message from them (`contracts/table.md`, *Gas and fees*). The table object reads them at most one time each 60 s, and keeps the last values.
- The recent events of the table: the last 50 events, in the order of their `lt`. An older event drops from the list. Each event holds the hash of the message of its transaction. For a message that the relay sent, the hash is the hash that the relay returned (*Chain reads*, time 2). The console reads the round history of the table page from the events in testnet mode (`demo.md`, *Round area*, intent 7). It also matches an event to the action that sent it by this hash (`demo.md`, *Reactions*).
- The refused transactions of the table (see *Terms*): the last 10, in the order in which the backend finds them. An `lt` of a jetton wallet and an `lt` of the table do not compare, so this list does not use the `lt` order. An older refused transaction drops from the list. Each one holds its sender, its exit code and the hash of its message. For a message that the relay sent, the hash is the hash that the relay returned. The table object finds the transaction of the table, or a different failed transaction, in the trace of that message (*Chain reads*, time 2). For a failed transaction before the table, the sender is the player wallet of the relayed message. The exit code is the exit code of the failed transaction. The console matches a refused transaction to the action that sent it by this hash (`demo.md`, *Reactions*).
- The maintainer field.
- The prediction field: the prediction, or null when no predicted message waits. The prediction field is a separate field next to the copy of the table state. It never changes a value of that copy (see *Predictions*).
- The field `endsRound` of each predicted message in the prediction field: true when that message ends a round, else false. The table object sets it at the add of the message, with the rule of *Predictions*: a Timeout and a Pass end a round, and a Leave ends a round when its player is on turn in the predicted copy at its add. So a browser never computes it.
- The removed predictions: the last 10, in the order in which the table object removed them. An older removed prediction drops from the list.

The maintainer field holds only the values of this table:

- The last Timeout to this table: its round id, its send time, and its state, sent or confirmed. The state is confirmed only after the table object finds the successful transaction of the table for that Timeout. It looks for it in the trace of the message of the Timeout (*In-flight marker*, step 2). An advance of the seqno of the maintainer wallet does not make the state confirmed.
- The state Timeout failing, after 3 failed Timeouts for the current round id of this table (see *Timeout scheduling*), with the exit code of the last failed Timeout. When the table object did not stop its Timeouts, the field holds no state.

The maintainer field holds no address, no TON balance, no other state and no Timeout count of the maintainer wallet. The console message gives these values (see *Console object*). So the table object reads no value of the maintainer wallet for its state messages.

### Predictions

Serves intents 1, 4, 5, 6, 7, 8, 9, 10, 11 and 12, and principles 1 and 6.

The chain confirms a Timeout, a Pass or a Leave some seconds after the backend sends it. The effect of these messages up to the draw comes only from values of the confirmed copy (`gameplay/round.md`, *Timeout* and *Pass*, and `gameplay/table-flow.md`, *Turn start*). So the table object can compute that effect at send time. The contract stays the only authority (principle 1). The contract still owns each rule, and the backend applies a copy of the rules. A prediction needs no change to a contract.

**Predicted messages.** The table object keeps a list of predicted messages, in the order of their send. Each predicted message holds these values:

- The kind: Timeout, Pass or Leave.
- The hash of the message. For a Timeout, the hash of the message of the maintainer wallet. For a Pass or a Leave, the hash that the relay returned.
- The round id of the confirmed copy at send time.
- The player of the message. For a Timeout, the player on turn.
- The send time.

The table object adds a predicted message at these times only:

1. **Timeout:** when the wallet object sends a Timeout for the table (*Timeout scheduling*, step 4). This applies to each Timeout, the first and the second in a row.
2. **Pass:** when the relay sends a Pass of the player on turn of the predicted copy (*Player message relay*, step 4).
3. **Leave:** when the relay sends a Leave of a player who has a seat in the predicted copy.

The relay adds a Pass or a Leave only after its send of step 4 succeeds. A relay refusal adds nothing. A relayed Join, a relayed Shoot, a Deposit and a Withdraw add no predicted message. The table object can send a second Timeout for a round id while its predicted message is still in the list. That send adds no second predicted message. The predicted message keeps its values and takes the hash of the new message. After the table object removed the predicted message of a Timeout, the next send of a Timeout adds a new predicted message.

Some predicted messages end a round. A Timeout and a Pass end a round. A Leave ends a round when its player is on turn in the predicted copy at its add. A Leave of a different player ends no round.

**Predicted copy.** The table object computes the predicted copy from the confirmed copy. It applies each predicted message in the list, in order, with the rules of the contract up to the draw:

- **Timeout:** the steps of `gameplay/round.md`, *Timeout*: the round ends, the timeout count of the player increases by 1, and a count of 2 removes the seat. Then the pot check of `gameplay/table-flow.md`, *Pot life*, and the turn start of `gameplay/table-flow.md`, *Turn start*, up to the draw.
- **Pass:** the steps of `gameplay/round.md`, *Pass*: the round ends, and the timeout count of the player becomes 0. Then the same pot check and turn start as a Timeout.
- **Leave:** the seat removal of `gameplay/table-flow.md`, *Leave*. For a player on turn, the round also ends, and the same pot check and turn start as a Timeout follow.

The turn start up to the draw gives the next player, each short-turn skip or removal, the blind charge, or a turn of none when too few seats stay. The predicted copy holds the seats, the balances, the pot and the player on turn. It holds no gate cards, no hit card, no outcome of a draw, no turn deadline and no new round id. Its turn deadline and its gate cards are null. Its round id is the round id of the confirmed copy.

**Relayed Leave and Join.** The relay can send a Leave or a Join while the list holds a predicted message. Then the table object computes the predicted copy again at once. A relayed Join adds a seat at the end of the seat order of the predicted copy. The seat has the next seat key (`gameplay/table-flow.md`, *Seats*). GameTable never uses a seat key two times: its next seat key starts at 1, and each Join adds 1 to it. So the confirmed copy keeps the next seat key. Each folded `SeatAdded` event sets it to the seat key of that event plus 1. A copy from the getters has no getter for the next seat key. Until it folds a `SeatAdded` event, such a copy uses a lower bound. The bound is the highest seat key of its seats and of the cursor of `get_round()`, plus 1. The bound is lower than the next seat key of the table when the seat with the highest key left before the first read. Then the predicted seat key of a relayed Join differs from the seat key on the chain. The Join makes no predicted message, and it never starts a turn in the predicted copy on its own. A relayed Leave adds its predicted message. So the predicted next player follows the seat order. For example, a Leave of the next player moves the predicted turn to the player after it. The relay search of a relayed Join can end with no transaction of the table, or with a refused transaction. Then the table object removes the seat of that Join from the predicted copy. The table object also removes that seat when it folds the transaction of that Join, with or without an exit code. After a successful Join, the confirmed copy holds the seat.

**Send.** Each time the list or the predicted copy changes, the table object sends a state message to each browser of the table at once. It does not wait for its next read. The prediction field holds the predicted copy and the list of predicted messages. With an empty list, the prediction field is null.

**Match.** A transaction of the table is the transaction of a predicted message in these cases. The table object takes the first predicted message of the list that matches:

- A Timeout: the sender is the maintainer wallet, and the body is a Timeout with the round id of the predicted message.
- A Pass: the sender is the player of the predicted message, and the body is a Pass.
- A Leave: the sender is the player of the predicted message, and the body is a Leave.

**Removal.** The table object removes a predicted message from the list in each of these cases. Each removal adds one removed prediction with the hash, the kind, the round id, the player, the outcome and the reason of a rollback:

| Case | Outcome | Reason |
|---|---|---|
| The table object finds the successful transaction of the message. The confirmed copy after it equals the predicted values of the message | confirmed | none |
| The table object finds the successful transaction of the message. The confirmed copy after it differs from the predicted values of the message. For example, a Join reached the chain first and changed the next player | rolled back | `differs` |
| The table object finds a failed Timeout or a refused transaction for the message, and the failed Timeout does not stop the Timeouts of its round id | rolled back | `exitCode`, with the exit code of the failed transaction |
| A predicted message that ends a round: a transaction that matches no predicted message changes the round id of the confirmed copy. For example, the player sent a Shoot first | rolled back | `roundChanged` |
| A Timeout: the re-check time passes with no transaction of the table. The table object does not sign the Timeout again (*In-flight marker*, step 4). A Pass or a Leave: the relay search ends with no transaction of the table (*Chain reads*, time 2) | rolled back | `messageExpired` |
| A Timeout: the failed Timeout of the message stops the Timeouts of its round id (*Timeout scheduling*, **Failed Timeouts**) | rolled back | `timeoutFailing` |

The predicted values of a message are the values of the predicted copy that the message changed. These are the round end, the timeout count, a seat removal and the pot. They are also the next player, each short-turn skip or removal and each blind charge. The table object compares the predicted values of the last state message that held the message with the same values of its transaction. It reads these values from the events of the transaction up to its first `RoundStarted` event. The player of that event is the next player. So a draw of adjacent gates after that event does not make the outcome `differs`. A Leave of a player not on turn ends no round, so its transaction gives no round end and no next player. A predicted message that ends no round stays in the list until its transaction or the end of its relay search. When the table object signs a Timeout again after a lost message (*In-flight marker*, step 5), it keeps the predicted message. After each removal, the table object computes the predicted copy again from the confirmed copy and the predicted messages that stay.

The backend decides the outcome of each predicted message, and each browser of the table reads it from the removed predictions. So each browser of the table reverts the same prediction for the same reason. Only the backend computes a prediction. No client computes a prediction of its own.

**Modes.** The table object makes predictions in testnet mode and in the local demo of `demo.md` (*Local run*). Simulated mode has no backend, and the sandbox applies each message in the same step. So simulated mode makes no prediction. The table object makes no prediction for an out-of-date table, because the backend stops each service other than the Timeout for that table (*Components*).

**One implementation.** The backend has one implementation of the turn pass and the pot check: the prediction rules. The confirmed fold of `apps/backend/src/table-fold.ts` applies the events of the chain and runs no turn pass and no pot check. The fold and the predicted copy use one implementation of each state change (MM1). These are the seat removal, the pot end, the skip, the blind charge, the round end and the turn start. A differential test on the sandbox plays messages on the contract. It compares each prediction with the result of the contract, in the same way as `apps/web/src/chain/simulated/table-fold-differential.test.ts`.

### Player message relay

Serves intents 1 and 4, `demo.md` intent 3, and principle 1.

The testnet console sends each player message through the relay:

1. The browser signs the external message of a test player wallet with the key of that player (`demo.md`, *Wallets*).
2. The browser sends the signed BOC to the Worker.
3. The relay checks the BOC. When a check fails, the relay sends nothing and returns an error to the browser.
4. The relay sends the BOC with no change through the TON HTTP API, with the API key of the backend.
5. When the backend knows the `TableOpened` event of the table of the message, the relay wakes the table object of that table (see *Chain reads*). Else the relay wakes no table object, and the send of step 4 still happens.

The backend knows the `TableOpened` event of a table in two ways: it folded that event, or the getter list of `contracts/lobby.md`, *Table list*, holds the table. A table is in the getter list exactly when its `TableReady` was sent, and GameLobby emits `TableOpened` in its `TableReady` step. So the table of a known `TableOpened` event always holds its config. The relay never wakes a table object for a table that is not ready (`versioning.md`, *Checks of the backend*, step 2), and the wake rule needs no request. When the backend later folds the `TableOpened` event of a table, it wakes the table object of that table one time. The table object then reads the chain one time.

The relay accepts a BOC only when each of these checks passes:

1. The BOC is one external message to a wallet whose code is the code of the test player wallets of the console.
2. Each internal message in it goes to a contract of this game. A contract of this game is one of these:
   - GameLobby.
   - A table that GameLobby deployed.
   - The jetton wallet of the table jetton of that player wallet, with an `AskToTransfer` whose `transferRecipient` is a table that GameLobby deployed (a deposit, `contracts/jetton.md`).

A table that GameLobby deployed is an address that equals `get_table_address(index)` of GameLobby for an index below `get_next_table_index()` (`contracts/lobby.md`, *Table address*).

The backend keeps the addresses of these tables in a cache. The `TableOpened` events of GameLobby and the getter list of `contracts/lobby.md`, *Table list*, fill the cache. A target in the cache passes the check with no request. For a target that is not in the cache, the relay does these steps, with one request for each getter:

1. The relay reads `get_origin()` of the target (`contracts/table.md`, *Getters*). When the target has no account or no code, the check fails.
2. The relay reads `get_table_address(origin.index)` of GameLobby. The address must equal the target.
3. The relay reads `get_next_table_index()` of GameLobby. `origin.index` must be below this value.

When both conditions pass, the relay adds the target to the cache. The relay never reads `get_table_address(index)` for each index to find a target. The request rate counts these 3 requests (see *TON HTTP API*, *Request rate*).

So the relay is not an open relay. The table of a message is its destination table, or the `transferRecipient` of its deposit.

The relay never holds the key of a player. It cannot sign a message, and it never changes a message. Each contract checks each message (intent 1). The relay decides only when it sends a message.

### Console object

Serves intents 2, 4 and 13, `demo.md` intents 3 and 6, and principle 1.

The console object is one Durable Object for the testnet console. It gives the console the data that no table object has: the lobby data, the wallet data and the maintainer status. The API key stays in the backend, as for the relay.

1. When the testnet console opens, the browser opens the console channel. It keeps the channel open on each page of the console.
2. In its first message, the browser sends the addresses of its 5 test player wallets. These addresses are public, so the console object holds no key of a player.
3. While at least one active console channel exists (see *Idle connections*), the console object reads the chain about every 5 s (see *TON HTTP API*, *Request rate*).
4. After each read, it sends one console message to each open console channel. When the first read for a channel fails after its tries, the console object closes that channel with 4001 `readFailed` (see *TON HTTP API*, **Failed reads**). When a later read fails, the channel stays open, and the console object reads again at its next read time.
5. When the last console channel closes, or the last active console channel becomes idle, the console object stops its reads and sets no alarm. It uses WebSocket Hibernation, as the table object does. It keeps the state of each console channel, active or idle, in the attachment of that WebSocket (see *Idle connections*).

Each read gets these values through the TON HTTP API:

- The TON balance of the maintainer wallet.
- For each test player wallet of each open console channel: its seqno, its TON balance and the DGS balance of its jetton wallet. The console object reads the address of each jetton wallet one time, from the getter of the jetton master.
- The new transactions of GameLobby, in the order of their `lt`. From them, the console object keeps the table of each event `TableOpened` in the lobby table list. It also keeps each `TableOpenRefused` and each `TableDeployBounced` message and each event `TableOpened`, with its `queryId` and its opener. For each open message of a test player wallet that passes all checks of the lobby, it keeps the `queryId` and the time of the open: the block time of that lobby transaction.
- The fee prices: config parameters 21 and 25. The console object reads them at most one time each 60 s, and keeps the last values.

**Exit code of a bounce.** The exit code of a `TableDeployBounced` comes from the failed transaction of the table in the trace of the bounce. When the TON HTTP API does not give that transaction yet, the console object stops its fold at that bounce. It looks again at its next read. When 60 s by block time passed since the bounce, or after 12 lookups, the console object folds the bounce with a null exit code.

At its first start, the console object makes the lobby table list in these steps:

1. It reads the account of GameLobby and keeps its last `lt`.
2. It reads the lobby table list with the getters of GameLobby and of each table, with the steps of `contracts/lobby.md`, *Table list*.
3. It folds only the transactions of GameLobby after the `lt` of step 1. The fold skips the table of a `TableOpened` event when that table is already in the list.

A table can open between step 1 and step 2. Then the getters give the table, and the fold also gives its `TableOpened` event, so step 3 skips it. So the list comes from the getters, and the events of GameLobby only keep it current. The table address of an index never changes, so the console object reads `get_table_address(index)` one time for each index.

The console object also gets the Timeout count and the last Timeout of the maintainer wallet from the wallet object (see *Wallet object*).

Each console message holds these values:

- The block time of the last read.
- The fee prices.
- The address of GameLobby and the address of the jetton master, from the environment of the backend. The console reads these two addresses only from the console messages (`demo.md`, *Chain connection*).
- The maintainer status: the address and the TON balance of the maintainer wallet, the Timeout count, the last Timeout with its table, and the state of the maintainer. The state is ok, low, too low or lost contact. The states ok, low and too low follow the rule of `demo.md`, *Maintainer status*. The state is lost contact when the last read of the maintainer wallet through the TON HTTP API failed. The maintainer status has the same shape as the maintainer status that the chain connection of simulated mode gives (`demo.md`, *Maintainer status*). So the status bar of the console works in the same way in both modes.
- The lobby table list: the address of each lobby table.
- The open results: each `TableOpenRefused` and each `TableDeployBounced` message to a test player wallet of that channel, with its `queryId` and its exit code. Each event `TableOpened` whose opener is a test player wallet of that channel, with its `queryId` and its table address. Each open of a test player wallet of that channel that passed all checks of the lobby, with its `queryId` and its time of the open (`demo.md`, *Open a table form*).
- For each test player wallet of that channel: its address, its seqno, its TON balance and its DGS balance.

### Idle connections

Serves intents 4 and 13, `demo.md` intent 12, and principle 9.

The browser decides whether each of its connections is active or idle, and it reports the state on each channel. The table object and the console object count the reports. They never judge the activity of a user on their own.

**Browser.** The testnet console follows these rules (`demo.md`, *Chain connection*):

1. A connection is idle while its tab is hidden: `document.visibilityState` is `hidden`.
2. A connection is idle while its tab is visible and the page got no input for 5 minutes. An input is one of these events: `pointermove`, `pointerdown`, `wheel`, `touchstart` and `keydown`.
3. A connection becomes active when its tab becomes visible, with no input. A visible tab that is idle because of no input becomes active at its next input.
4. Both channels of a page have the same state, because they belong to one tab.
5. The browser sends its current state on a channel at once after each open of that channel. It sends the state again on each channel each time the state changes. On the console channel, the activity report follows the hello of step 2 of *Console object*.

The idle time of 5 minutes is one named constant in the web code. A test can set a shorter value. No URL parameter sets it.

**Backend.** The table object and the console object follow these rules:

1. Each object keeps the state of each WebSocket in the attachment of that WebSocket: the open time and the state of the last activity report. So the state stays correct after the object hibernates.
2. A WebSocket with no activity report counts as active from its open for at most 30 s. After 30 s with no activity report, it counts as idle. So a tab with an old web build stops the reads.
3. The periodic read counts only active connections (*Chain reads*, time 1, and *Console object*, step 3).
4. An idle connection stays open. The object still sends each state message and each console message to it.
5. When a WebSocket reports active, and the last read of the object is at least one read interval old, the object reads the chain at once. The read interval is 2 s for a table object and 5 s for the console object. After the read, the object sends a state message or a console message to each browser. Then the periodic reads continue. When the last read is younger, the next periodic read comes at its usual time.
6. When the last active connection becomes idle, a table object sets its alarm again with the rules of *Chain reads*. The console object deletes its alarm.
7. An activity report with a state other than active and idle changes nothing.

The table object keeps the reads of times 2, 3 and 4 of *Chain reads* for an idle table (principle 9).

The browser shows an idle channel as paused until the first message after the connection becomes active again (`demo.md`, *Status bar*). So the console never shows old data as live.

### Backend messages

Serves intents 4 and 13.

- The browser sends an activity report on each table WebSocket and on each console channel: `{"kind": "activity", "state": "active"}` or `{"kind": "activity", "state": "idle"}`. The backend API schema holds it (`versioning.md`, *Backend API schema*). On a table WebSocket, the activity report is the only message of the browser. On a console channel, it follows the hello.

- Each address in a message of the backend to a browser has the raw form `0:<hex>`: the workchain 0, a colon and the 64 hex digits of the account id.
- The Worker closes a table WebSocket with one of these codes:
  - **4000 `notReady`:** the table is not ready. The Worker first sends the hello message and one state message with a null version and a null config.
  - **4001 `readFailed`:** a read of the first start failed after its tries: the read of the version of the table in the Worker, or a read of the first load of the table object (see *TON HTTP API*, **Failed reads**). The backend stores no part of the state of that table.
- The console object closes a console channel with 4001 `readFailed` when its first read for that channel fails after its tries (see *TON HTTP API*, **Failed reads**).
- After each close of a table WebSocket, the console opens it again 10 s later. So the console sees a table become ready, and a failed first load runs again. After a close with 4001, the table page shows the reaction `R4 TableReadFailed` (`demo.md`, *Reactions*).

### Known failure modes avoided

Serves intents 2 and 3.

The design avoids these failures:

- A retry that cannot run because a lock is still held. The backend uses no lock.
- An in-flight marker that never clears when a message is lost. The re-check time limits the marker.
- A seqno that one wallet uses for two tables. The wallet object sends one message at a time.
- A wait time that the backend computes before any latency sample exists (NaN). The defaults apply until 20 samples exist.
- A Timeout that the table always rejects and that the backend sends again with no end. The backend sends at most 3 failed Timeouts for each round id.
- A deadline that the backend checks against a server clock. The backend checks the block time.
- A 429 answer of the TON HTTP API that stops a flow in the middle. The backend sends the same request again with a growing wait, up to 5 tries (see *TON HTTP API*, **Rate limit answer**).
- A table copy that holds only a part of the first load. The table object stores nothing when a read of the first load fails.

### Exceptions to full automation

Serves principle 8.

These checks need a live Cloudflare deploy and testnet TON. The operator must log in, set the secret and send TON to the maintainer wallet, so the checks cannot run with no human step:

- The block lag on a live deploy.
- A full Timeout on testnet from a deployed backend.
- The rows written with idle tabs (intent 13). After a deploy, the operator leaves the lobby page and one table page open and idle for one night. Pass: the Durable Objects rows written of that UTC day stay below 50,000 in the Cloudflare dashboard, and no request fails with the rows-written error. The check reads the dashboard, so it needs a human step. When a command can read the rows written of one day, a script runs the check, and this exception ends.

The automated tests run the backend in workerd with a fake TON HTTP API and a fake block time. They use no network (principle 5). The exceptions are the full-stack test and the smoke check of the local demo of `demo.md`. They run the backend on the local machine against a sandbox chain that answers as toncenter, with the real clock (see *Local run*). A fixed random seed makes their results repeat (principle 5).

## Acceptance criteria

- [ ] A test plays a full game on the emulator with no backend. Each message comes from a test wallet. Each result and each balance change matches the rules of `gameplay/round.md` and `gameplay/table-flow.md`. (intent 1)
- [ ] A Timeout from the maintainer address after the turn time expires succeeds. A Timeout from each other address fails and changes nothing. (intent 2)
- [ ] A Timeout with too little TON for its gas fails and changes no balance and no game state. (intent 2)
- [ ] A test moves the emulator time past the turn deadline and sends no Timeout. Each player balance, the pot, the seat order and the player on turn stay unchanged. (intent 3)
- [ ] During that pause, a Leave from a seated player who is not on turn succeeds. A Withdraw from a player with no seat succeeds. (intent 3)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the word `maintainer` and the word `production`. A test checks this with a text search, with no human step (principle 8). (intent 3)
- [ ] A test reads the player on turn and the turn deadline of a table through an event or a getter of GameTable. The values match the state of the table. (intent 4)
- [ ] A Timeout from the maintainer one second before the turn deadline fails on the emulator. Each player balance, the pot, the seat order, the player on turn and the timeout count stay unchanged. (intent 1)
- [ ] A Timeout from the maintainer after the turn time expires, with a round id that is not the current round id, fails and changes nothing. (intent 1)
- [ ] A test sends a valid Timeout, then a second Timeout with the same round id. The second Timeout fails and changes nothing. (intent 1)
- [ ] A backend test sets the fake block time before the turn deadline when the alarm fires. The table object sends no Timeout and sets the alarm again. (intent 1)
- [ ] A backend test sets the clock of the table object 30 s later than the fake block time. The table object sends no Timeout before the fake block time reaches the turn deadline. (intent 1)
- [ ] A backend test makes two table objects request a Timeout at the same time through one wallet object. The two messages carry different seqnos. (intent 2)
- [ ] A backend test makes the fake TON HTTP API drop a sent Timeout. Until the re-check time, the table object looks for the transaction every 3 s and sends no second Timeout. After the re-check time, the round did not change and the seqno of the maintainer wallet did not advance, and the table object sends the Timeout again with a new expiry time. (intent 2)
- [ ] A backend test makes the fake TON HTTP API accept a sent Timeout and advance the seqno of the maintainer wallet, but the round does not change. After the re-check time, the table object asks the wallet object for no second Timeout from the marker. It removes the marker and runs *Timeout scheduling* again. (intent 2)
- [ ] A backend test reads the expiry time of each message that the wallet object signs. It is 60 s after the signing. (intent 2)
- [ ] A backend test with a fake clock sends a Timeout. The fake TON HTTP API applies it 1 s before its expiry time, but shows its trace only 5 s after the expiry time. The table object finds the transaction of the table before the re-check time. The state of the last Timeout becomes confirmed, and the table object sends no second Timeout. (intent 2)
- [ ] A backend test makes the round change before the re-check time. After the re-check time, the table object removes the in-flight marker and sends no Timeout. (intent 2)
- [ ] A backend test starts a table object with no latency sample. The alarm time is a finite number: the turn deadline plus 1.5 s. (intent 3)
- [ ] A backend test gives a table object 19 samples of block lag. The alarm margin is 1.5 s. After the 20th sample, the alarm margin is the 95th percentile of the block lag of the samples plus 0.5 s. (intent 3)
- [ ] A backend test connects one browser to a table object, and the browser reports active. The table object reads the fake TON HTTP API about every 2 s and sends a state message after each read. After the browser disconnects, with no pending turn deadline, the table object sets no alarm and makes no read. (intent 4)
- [ ] A backend test with no connected browser and a pending turn deadline makes no read until the alarm of the turn deadline fires. (intent 4)
- [ ] A backend test with a fake clock relays a message for an open table whose `TableOpened` event the backend knows, with no connected browser. The fake TON HTTP API applies the message 7 s after the relay. Every 3 s, the table object looks for the transaction of the table in the trace of the message. After the fake API applies the message, the table object reads the chain one time. When the read finds a pending turn deadline, the table object sets its alarm to that turn deadline plus the alarm margin. (intent 4)
- [ ] A backend test with a fake clock relays a message that the fake TON HTTP API never applies. The table object looks every 3 s until 7 s after the expiry time of the message. At that time, it does one last lookup and stops its search. Then it reads the chain one time, and with no pending turn deadline and no connected browser, it sets no alarm. (intent 4)
- [ ] A backend test makes the fake TON HTTP API apply each Timeout of one round id as a failed Timeout with exit code 1100. After the third failed Timeout, the table object sends no fourth Timeout for that round id, also after the turn deadline. The maintainer field of the state message shows the state Timeout failing with exit code 1100. After the round id changes, the table object sends a Timeout again at the next turn deadline. (intent 2)
- [ ] A backend test in workerd with a fake TON HTTP API and a fake clock opens one console channel, sends 5 player wallet addresses and reports active. The console object reads the fake API about every 5 s and sends one console message after each read. The message holds the block time, the fee prices, the maintainer status, the lobby table list, the open results, and the seqno, the TON balance and the DGS balance of each of the 5 wallets. The test uses no network. (intent 4, `demo.md` intent 6)
- [ ] A backend test in workerd with a fake TON HTTP API starts the console object with a lobby whose `get_next_table_index()` is 3. Index 1 has no table wallet, the other two have one. The first console message lists the tables of index 0 and 2. Then the fake API adds a lobby transaction with a `TableOpened` event for index 3. The next console message lists three tables, and its open results hold that `TableOpened` when its opener is a test player wallet of the channel. The test uses no network. (intent 4)
- [ ] The same test closes the console channel. After that, the console object makes no read and sets no alarm. (intent 4)
- [ ] A backend test with a fake clock lets the fake TON HTTP API fail each read of the maintainer wallet. The next console message shows the maintainer state lost contact. (intent 4, `demo.md` intent 6)
- [ ] A backend test sends 2 Timeouts from 2 table objects through one wallet object. The Timeout count in the console message is 2. The fake TON HTTP API receives no request for the count. (intent 2)
- [ ] A backend test with a fake clock counts the requests to the fake TON HTTP API for 60 s, with 2 tables with an active connection and one active console channel. The count is less than 600. (intent 4)
- [ ] A backend test sends to the relay a BOC whose internal message goes to an address that is not a contract of this game. The relay sends nothing to the fake TON HTTP API and returns an error. A BOC to a wallet with a different code gets the same result. (intent 1)
- [ ] A backend test sends to the relay a valid BOC of a test player wallet. The fake TON HTTP API receives the same BOC, byte for byte. (intent 1)
- [ ] A backend test sends to the relay a valid BOC with a Join to a table that passes the relay check and whose `TableOpened` event the backend does not know. The fake TON HTTP API receives the BOC. No table object of that table exists: the list of table object ids is empty. (intent 4, `versioning.md` intent 3)
- [ ] A backend test sends to the relay a BOC with a Join to an address that the fake GameLobby gives as `get_table_address(5)`, while `get_next_table_index()` is 5. The relay sends nothing and returns an error. When `get_next_table_index()` is 6, the relay sends the same BOC. (intent 1)
- [ ] A backend test reads a state message after one Timeout to the table. It holds the block time, the fee prices and the maintainer field with the last Timeout to this table. The maintainer field holds no address, no TON balance and no Timeout count. During the reads of the table object, the fake TON HTTP API receives no request for the maintainer wallet. (intent 4, `demo.md` intent 6)
- [ ] A backend test gives the table object one transaction two times. The table object applies it one time, and the last applied `lt` does not decrease. (intent 4)
- [ ] A backend test makes the fake TON HTTP API answer one request with HTTP 429 three times, and then answer it. The backend sends the same request 4 times, after waits of 1 s, 2 s and 4 s, and the read succeeds. (intent 4)
- [ ] A backend test makes the fake TON HTTP API answer each try of one request with HTTP 429. The backend sends the request 5 times, after waits of 1 s, 2 s, 4 s and 8 s, and then the request fails with the 429 error. (intent 4)
- [ ] A backend test makes the fake TON HTTP API fail `get_config()` with HTTP 429 at each try, at the first start of a table object. The table WebSocket closes with 4001, and the storage of the table object holds no table copy, no config and no version. When the read succeeds at the next connect, the state message holds the table state, the config and the version. (intent 4)
- [ ] A backend test makes the first read of the console object fail after its tries. The console object closes the console channel with 4001. With an open channel after its first read, a failed read keeps the channel open, and the next read sends a console message. (intent 4)
- [ ] A backend test makes the fake TON HTTP API answer each send of a Timeout with HTTP 429. The wallet object stops its tries before the expiry time of the message, and it sends no request for that message after the expiry time. (intent 2)
- [ ] A backend test starts a table object for a ready table. Each state message holds the config of `get_config()` and the version of `get_version()`. The fake TON HTTP API gets one `get_config()` request from that table object. For an out-of-date table, the state message holds the version and a null config. (intent 4)
- [ ] A backend test connects a table WebSocket to a table whose `get_version()` gives 0.0.0. The browser gets the hello message and one state message with a null version and a null config, and the WebSocket closes with code 4000. When the read of `get_version()` fails, the WebSocket closes with code 4001. (intent 4)
- [ ] A backend test folds a table transaction with the events of a round. The next state message holds these events in the order of their `lt`. (intent 4, `demo.md` intent 7)
- [ ] A backend test folds 51 events and 11 refused transactions of one table. The next state message holds the last 50 events in the order of their `lt`. It holds the last 10 refused transactions in the order in which the backend found them. (intent 4)
- [ ] A backend test relays a Join that the table accepts. Each event of the transaction of the Join in the next state message holds the hash that the relay returned. (intent 4, `demo.md` intent 8)
- [ ] A backend test relays a Join that the table refuses with exit code 1203. The next state message holds a refused transaction with the sender of the Join, the exit code 1203 and the hash that the relay returned. (intent 4, `demo.md` intent 8)
- [ ] A backend test with a fake clock relays a message. The fake TON HTTP API applies it 1 s before its expiry time, but shows its trace only 5 s after the expiry time. The table object finds the transaction of the table before its search ends. The next state message holds its events with the hash that the relay returned. (intent 4, `demo.md` intent 8)
- [ ] A backend test relays a Deposit whose jetton wallet fails with exit code 47, so the table gets no message. The next state message of the table holds a refused transaction. It has the player wallet, the exit code 47 and the hash that the relay returned. The table object stops its search at that failed transaction. (intent 4, `demo.md` intent 8)
- [ ] A backend test sends a Timeout. The fake TON HTTP API advances the seqno of the maintainer wallet, and the trace of the message holds no transaction of the table. The last Timeout of the state message stays sent. When the trace holds the successful transaction of the table, the last Timeout becomes confirmed. (intent 2)
- [ ] A backend test sets the address of GameLobby and the address of the jetton master in the environment of the backend. Each console message holds both addresses in the raw form. (intent 4)
- [ ] A backend test folds a `TableDeployBounced` whose trace never holds the failed transaction of the table. Before 60 s by the fake block time and before 12 lookups, the console message holds no result for that open. After that, the open result holds the bounce with a null exit code. (intent 4)
- [ ] A backend test reads the addresses of each state message and each console message. Each address has the raw form `0:<hex>`. (intent 4)
- [ ] A backend test with a fake clock sends the first Timeout of a player. Before the fake TON HTTP API applies it, the table object sends a state message. Its prediction field holds the round end, a timeout count of 1 and the next player. The copy of the table state in the same message still holds the old player on turn and a timeout count of 0. (intents 4, 5 and 6)
- [ ] A backend test sends the second Timeout in a row of a player. The prediction field holds the removal of the seat of that player and the next player. (intents 5 and 6)
- [ ] A backend test reads each prediction field of the tests of this list. No prediction field holds gate cards, a hit card, an outcome, a turn deadline or a new round id. (intent 6)
- [ ] A backend test relays a Pass of the player on turn. The next state message holds a prediction with the round end, a timeout count of 0 for that player and the next player. (intents 5 and 6)
- [ ] A backend test relays a Leave of a seated player who is not on turn. The next state message holds a prediction with the removal of that seat and no turn change. A Leave of the player on turn also gives the round end and the next player. (intents 5 and 6)
- [ ] A backend test relays a Join and a Shoot with no predicted message in the list. The next state message holds a null prediction field. (intents 7 and 8)
- [ ] A backend test sends a Timeout of a player on the last seat, then relays a Join. The next state message holds a prediction whose next player is the new seat. A relayed Leave of the predicted next player moves the predicted turn to the player after it. (intent 10)
- [ ] A backend test lets the fake TON HTTP API apply a predicted Timeout with success. The next state message holds a null prediction field and a removed prediction with the outcome confirmed. (intent 11)
- [ ] A backend test lets the fake TON HTTP API apply a Join before a predicted Timeout, so that the next player on the chain differs. The removed prediction has the outcome rolled back and the reason `differs`. (intent 11)
- [ ] A backend test lets the fake TON HTTP API apply a predicted Timeout as a failed Timeout with exit code 1100. The removed prediction has the outcome rolled back, the reason `exitCode` and the exit code 1100. A relayed Pass that the table refuses with 1302 gives the same result with 1302. (intent 11)
- [ ] A backend test applies a Shoot of the player on turn before a predicted Timeout. The round id changes with no `RoundEnded` event of the Timeout. The removed prediction has the reason `roundChanged`. (intent 11)
- [ ] A backend test sends a Timeout. The fake TON HTTP API advances the seqno of the maintainer wallet and shows no transaction of the table. After the re-check time, the removed prediction has the reason `messageExpired`. (intent 11)
- [ ] A backend test lets the fake TON HTTP API drop a predicted Timeout. After the re-check time, the table object signs the Timeout again. The prediction field still holds the predicted message, with the hash of the new message, and no removed prediction exists for it. (intent 11)
- [ ] A backend test lets the fake TON HTTP API fail 3 Timeouts of one round id. After the third failed Timeout, the removed prediction has the reason `timeoutFailing`. (intent 11)
- [ ] A backend test opens two browsers on one table and rolls back one prediction. Both browsers get the same removed prediction, with the same outcome and the same reason. (intent 11)
- [ ] A differential test on the sandbox plays random sequences of Timeouts, Passes, Leaves and Joins. For each predicted message, the values of the prediction equal the values of the contract after the transaction of that message. (intent 9, MM1)
- [ ] A test of simulated mode plays a Timeout, a Pass and a Leave. No state of the console holds a prediction. (intent 12)
- [ ] A backend test in workerd with the fake TON HTTP API and the fake clock opens one table WebSocket with no pending turn deadline. Then the test sends an idle report. After the current read, the table object makes no read for 10 minutes of fake time and sets no alarm. Then the test sends an active report. The table object reads at once and sends one state message. File: `apps/backend/test/idle-reads.test.ts`. Command: `bun run backend:test -- idle-reads`. (intent 13)
- [ ] The same test file opens an idle table WebSocket with a pending turn deadline. The table object sets its alarm to the turn deadline plus the alarm margin, and then it sends the Timeout. (intent 13, principle 9)
- [ ] The same test file opens an idle table WebSocket with an in-flight marker. The table object searches every 3 s until the marker ends. (intent 13, principle 9)
- [ ] The same test file opens an idle table WebSocket with a relayed message that waits. The table object searches every 3 s until the search ends. (intent 13)
- [ ] The same test file opens two table WebSockets, one active and one idle. The table object reads about every 2 s. When the active one closes, the reads stop. (intent 13)
- [ ] The same test file opens one table WebSocket that sends no activity report. The table object reads about every 2 s for 30 s after the open. After that, it makes no periodic read. (intent 13)
- [ ] The same test file opens one console channel that reports idle. The console object makes no periodic read and sets no alarm. An active report gives one read at once and one console message. (intent 13)
- [ ] The same test file reads the attachment of an idle table WebSocket and of an idle console channel. Each attachment holds the open time and the state idle. (intent 13)

## Open questions

- The backend predicts a Timeout of player A. Then it predicts a relayed Pass of player B that follows the Timeout. Player A acts before the Timeout lands, so the round changes. The fourth row of the table in *Predictions*, **Removal** (reason `roundChanged`), rolls back the predicted Pass of player B. The Pass of player B can still land and succeed on the chain after that rollback. Does this rollback fit intent 11, "the confirmed state shows that the message cannot apply"? Option 1: keep the rule. The screen is briefly wrong, and the next confirmed state corrects it. Option 2: keep the prediction of player B and check it again on the new round. Until the question has an answer, the code follows the fourth row.
