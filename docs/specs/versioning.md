---
title: Versioning
created: 2026-12-18T22:35:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/architecture]]"
  - "[[docs/specs/repository]]"
  - "[[docs/specs/contracts/lobby]]"
  - "[[docs/specs/contracts/table]]"
---

# Versioning

## Requirements

### Purpose
This spec sets how the contracts, the backend and the web client carry a version, and how each one checks that the others are compatible.

### Intent
1. Each version must use the form MAJOR.MINOR.PATCH. Only a manual decision changes MAJOR.
2. Each change of a contract interface or a backend API must increase MINOR, also when the change is compatible. Each other change increases PATCH.
3. The contracts, the backend and the web client are compatible only when their MAJOR.MINOR values are equal. Each component must check this before it acts, and must report a mismatch.
4. CI must fail when a contract interface or a backend API changes and MINOR does not increase.

## Design

### Terms

- **Component:** the contracts, the backend or the web client. The contracts are one component.
- **Contract interface:** the messages, the getters and the events of a production contract (GameLobby and GameTable). The ABI that the Acton build writes for a contract describes its contract interface.
- **Backend API:** each request and each message that the backend accepts from the web client or sends to it.
- **Release:** one set of builds and deploys that carries one version.
- **Out of date:** a table whose contract MAJOR.MINOR is not equal to the MAJOR.MINOR of the backend.

### Scope

The decisions in this spec hold for the demo stage.

### One shared version

Serves intents 1 and 2.

The repo has one version. Each release sets this version for the contracts, the backend and the web client. So the three components of one release always carry the same version.

A change of a backend API increases MINOR for all three components. So the contracts of the new release carry the new version, also when the contract code did not change. The new release needs a new deploy of the contracts.

### Version source

Serves intents 1 and 2.

- A file `version.json` at the root of the repo holds the version and the interface hashes (see *CI check*).
- A developer changes the version in this file by hand. No tool changes MAJOR.

### Contract version

Serves intent 3.

1. The deploy of GameLobby sets the version in the data of the lobby. The deploy script reads the version from `version.json`.
2. When GameLobby deploys a GameTable, it writes its own version into the data of the new table.
3. GameLobby and GameTable each have a getter that returns MAJOR, MINOR and PATCH as three integers.

So a table always carries the version of the lobby that deployed it. A client reads the version of each table through its getter.

### Backend and web client version

Serves intent 3.

- The build of the backend embeds the version from `version.json` as a constant.
- The build of the web client embeds the version from `version.json` as a constant.
- The backend sends its version in the first message of each WebSocket to a browser.

### Checks of the backend

Serves intent 3.

1. Before the backend serves a table, it reads the version of the table through the getter.
2. When the contract MAJOR.MINOR equals the MAJOR.MINOR of the backend, the backend serves the table.
3. Else the table is out of date. The backend reports the table as out of date to each browser of the table. The backend sends no Timeout for an out-of-date table.

### Checks of the web client

Serves intent 3.

1. The web client reads the version of the backend from the first message of the WebSocket.
2. The web client reads the version of the table through the getter.
3. When a MAJOR.MINOR value is not equal to the MAJOR.MINOR of the web client, the web client reports the mismatch to the player. It sends no message for the player to that table.

### CI check

Serves intents 2 and 4.

- CI computes one hash of the ABI of each production contract, from the output of the Acton build.
- CI computes one hash of the backend API schema.
- `version.json` stores each hash together with the version.

CI fails in each of these cases:

1. A computed hash is not equal to the hash that `version.json` stores.
2. A hash in `version.json` is not equal to the same hash in the previous commit, and MINOR in `version.json` is not greater than MINOR in the previous commit.

So a developer who changes an interface must increase MINOR and store the new hash in the same commit.

TestGameTable is not a production contract. CI computes no hash for it.

## Acceptance criteria

- [ ] The version in `version.json` matches the pattern `^[0-9]+\.[0-9]+\.[0-9]+$`. A CI test checks this. (intent 1)
- [ ] The CI check never writes to `version.json`. (intent 1)
- [ ] A test runs the CI check on a fixture in which the ABI hash of GameTable changes and MINOR does not increase. The check fails. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture in which the backend API hash changes and MINOR does not increase. The check fails. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture in which an ABI hash changes and MINOR increases. The check passes. (intent 4)
- [ ] A test deploys GameTable through GameLobby. The getter of the table returns the version of the lobby. (intent 3)
- [ ] A backend test gives the table object a table whose MINOR is lower than the MINOR of the backend. The backend reports the table as out of date and sends no Timeout after the turn deadline. (intent 3)
- [ ] A web client test gives the web client a backend version with a different MINOR. The web client reports the mismatch and sends no message to the table. (intent 3)

## Open questions

- Does MINOR go back to 0 when MAJOR increases? If yes, intent 4 makes CI fail on a manual MAJOR increase that changes an interface. Intents 2 and 4 then need a revise.
- Which change increases PATCH: each push, each merge to the main branch or each release? A test of the PATCH rule (principle 4) needs this answer.
- How does a contract check compatibility before it acts, and how does it report a mismatch (intent 3)? The contracts call no other component.
- An out-of-date table gets no Timeout, so an idle player on turn stops the game of that table. How does this agree with principle 9?
- What is the file of the backend API schema, and which format does it use?
- What are the getter names for the version? `contracts/table.md` keeps the getters of GameTable open.
