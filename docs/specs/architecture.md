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
1. The contracts must decide every game result and every balance change. The backend decides only when a message is sent.
2. The maintainer must be one authenticated address that the operator controls. The backend uses it, and it pays the gas of each Timeout.
3. When the backend stops, the game may pause. A pause must never change a balance or a game result. The README must state this risk under `## Known risks`.
4. Clients (the backend and a later web page) must read the game state from the events and the getters of the contracts.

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

### Components

Serves intents 1, 2 and 4.

| Component | Does | Never does |
|---|---|---|
| GameLobby | Deploys GameTable contracts (see `contracts/lobby.md`). | Holds a player jetton. |
| GameTable | Keeps the seats, the balances, the pot and the turn. Runs every check of every message. Decides every game result and every balance change. Checks the time and keeps the timeout count of each Timeout. | Trusts a value that a message gives for a result, a balance or a seat list. |
| Table jetton | Moves jettons between wallets for a deposit and a withdraw (see `contracts/jetton.md`). | Moves money inside a table. |
| Backend | Reads the state of each table. Sends a Timeout from the maintainer address when the turn time of a table expires, also for an out-of-date table (see `versioning.md`). Pays the gas of each Timeout. Sends the state of a table to the browsers. For an out-of-date table, it stops each service other than the Timeout. | Decides a game result or a balance. Sends a message for a player. |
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

The README has a heading `## Known risks`. The text under that heading states this risk and the fix for a production version (principle 7).

### Client reads

Serves intent 4.

Each client reads the game state only from the events and the getters of the contracts. `contracts/table.md` sets each event and each getter.

A client can keep a copy of the state, for example in a database. The contracts stay the source of the state. When a copy and the contract state differ, the contract state is correct.

### Backend platform

Serves intents 2, 3 and 4.

The backend runs on Cloudflare Workers, on the free plan. The free plan has these limits, and the operator accepts them:

- Durable Object alarms have no documented precision. A Timeout can arrive some seconds after the turn deadline. The rules allow a late Timeout.
- When the free plan reaches a daily limit, the backend stops until 00:00 UTC. The game pauses (see *Backend stop*).
- The free plan documents no CPU limit for a Durable Object.

The backend has these parts:

- One Worker. It sends each browser request for a table to the table object of that table.
- One table object for each GameTable. It is a Durable Object with SQLite storage. The Worker finds it by the address of the table.
- One wallet object for the maintainer wallet. It is a Durable Object.

The backend uses no Postgres or Supabase database, no global block watcher and no lock between processes. A Durable Object runs one request at a time, so one table object needs no lock. The seats and the deadlines are on-chain, so the backend keeps no other source of them.

### Table object

Serves intents 1, 3 and 4.

The table object keeps a copy of the state of one table in its storage:

- The table object folds the events of the table in the order of their `lt`.
- It stores the last applied `lt`. This value only increases.
- It ignores a transaction with an `lt` at or below the last applied `lt`. So a transaction that it reads two times changes the state one time only.
- At its first start, it reads the state from the getters of GameTable. Then it folds the events after that state.

The table object sends the state to each browser of the table through a WebSocket. It uses WebSocket Hibernation, so the table object can leave memory while the WebSockets stay open.

The copy is not the source of the state (see *Client reads*).

### Chain reads

Serves intent 4.

The table object reads the chain only while the table is active:

1. About every 2 s, the table object reads the account of the table through a TON HTTP API, for example its last `lt` and hash.
2. When the last `lt` changed, the table object reads the new transactions and folds their events.
3. When the table is idle, the table object stops the reads.

A table is active when a turn deadline is pending or a browser of the table is connected. Else the table is idle.

The backend keeps no stream open and has no global block watcher. The table object uses one alarm for the reads and for the Timeout. It sets the alarm to the earlier of the next read and the Timeout time.

### Timeout scheduling

Serves intents 1, 2 and 3, and principle 9.

1. The table object sets its alarm to the turn deadline plus the alarm margin.
2. When the alarm fires, the table object reads the block time from the chain. It does not use its own clock.
3. When the block time is before the turn deadline, the table object sends no Timeout. It sets the alarm again.
4. Else, when the round did not change, the table object asks the wallet object to send a Timeout. The Timeout holds the current round id.
5. When the round changed, the table object sends nothing.

GameTable checks the deadline on-chain. So a Timeout that arrives early fails on-chain and changes nothing. It costs only a fee.

### In-flight marker

Serves intents 2 and 3, and principle 9.

The table object writes one in-flight marker for each Timeout that it sends. The marker holds these values:

- The hash or the BOC of the message.
- The round id.
- The send time.
- The re-check time.

The table object uses the marker as follows:

1. Before a send, the table object reads the marker. When a marker for the current round id exists and its re-check time is in the future, the table object sends nothing.
2. Until the re-check time, the table object looks for the transaction of the message by its hash.
3. After the re-check time, the table object reads the round from the chain. When the round changed, it removes the marker. When the round did not change, it asks the wallet object to send the Timeout again. It writes a new marker.

The search for the message stops at the re-check time. So a lost message never blocks a new send. A Timeout that the table object sends two times is safe. The second Timeout fails the round id check and changes nothing.

### Wallet object

Serves intent 2.

The wallet object sends each message of the maintainer wallet, one at a time. So two tables never use the same seqno.

1. The wallet object reads the seqno of the maintainer wallet from the chain.
2. It signs one message with that seqno and a short expiry time, and sends it.
3. It sends the next message only after the chain seqno increases or the expiry time passes.

After the expiry time, a lost message can never arrive. So the wallet object can use that seqno again with no risk.

### Maintainer key

Serves intent 2.

- The backend stores the ed25519 secret key of the maintainer wallet as a Workers secret. It stores the key, not the mnemonic.
- The command `cf workers secrets update <name>` sets the secret.
- The maintainer wallet holds only a small TON balance.
- The TON libraries need `globalThis.window = globalThis` at the entry of the Worker. A measurement in workerd shows this.

### Latency stats

Serves intents 2 and 3.

The table object measures these values:

- The alarm delay: the fire time of the alarm minus its target time.
- The send delay: the time from a send to the time that the table object sees the transaction.
- The clock offset: the block time minus the clock of the table object.

The table object sets the alarm margin and the re-check time from these values. Before the first sample exists, it uses a fixed default margin and a fixed default re-check time. So each computed time is a finite number.

### Browser countdown

Serves intent 4.

The browser shows the countdown from the on-chain turn deadline. With each state message, the backend sends the turn deadline and its current block time. The browser computes the offset of its own clock from that block time. The browser does not count down from its own clock alone.

### Known failure modes avoided

Serves intents 2 and 3.

The design avoids these failures:

- A retry that cannot run because a lock is still held. The backend uses no lock.
- An in-flight marker that never clears when a message is lost. The re-check time limits the marker.
- A seqno that one wallet uses for two tables. The wallet object sends one message at a time.
- A wait time that the backend computes before any latency sample exists (NaN). The defaults apply until a sample exists.
- A deadline that the backend checks against a server clock. The backend checks the block time.

### Exceptions to full automation

Serves principle 8.

These checks need a live Cloudflare deploy and testnet TON. The operator must log in, set the secret and send TON to the maintainer wallet, so the checks cannot run with no human step:

- The alarm delay and the send delay on a live deploy.
- A full Timeout on testnet from a deployed backend.

The automated tests run the backend in workerd with a fake TON HTTP API and a fake block time. They use no network (principle 5).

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
- [ ] A backend test makes the fake TON HTTP API drop a sent Timeout. After the re-check time, the round did not change, and the table object sends the Timeout again. (intent 2)
- [ ] A backend test makes the round change before the re-check time. After the re-check time, the table object removes the in-flight marker and sends no Timeout. (intent 2)
- [ ] A backend test starts a table object with no latency sample. The alarm time is a finite number: the turn deadline plus the default margin. (intent 3)
- [ ] A backend test gives the table object one transaction two times. The table object applies it one time, and the last applied `lt` does not decrease. (intent 4)

## Open questions

- Which fix for a production version does the README name for the pause risk (principle 7)?
- What are the default alarm margin and the default re-check time? How many samples does the table object need before it uses the latency stats?
- Which TON HTTP API provider does the backend use? Where does the backend store the API key of that provider?
- How does a table object learn that its table is active when no browser of the table is connected?
- How many active tables fit in the daily limits of the free plan, with a read about every 2 s?
