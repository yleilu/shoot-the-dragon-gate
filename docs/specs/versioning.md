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
2. Each change of a contract interface or a backend API must increase MINOR, also when the change is compatible, from the first release tag (`v0.1.0`) on. Before that tag, such a change keeps the version. Each other change increases PATCH.
3. The contracts, the backend and the web client are compatible only when their MAJOR.MINOR values are equal. The backend and the web client must check this before they act, and must report a mismatch.
4. CI must fail when a contract interface or a backend API changes and neither MAJOR nor MINOR increases. When the repo has no release tag, the CI version check checks only the form of the version and that each hash in `version.json` equals the computed hash.

## Design

### Terms

- **Component:** the contracts, the backend or the web client. The contracts are one component.
- **Contract interface:** the messages, the getters and the events of a production contract (GameLobby and GameTable). The ABI that the Acton build writes for a contract describes its contract interface.
- **Backend API:** each request and each message that the backend accepts from the web client or sends to it. This includes the requests to the relay, the state messages and the console messages (`architecture.md`).
- **Release:** one set of builds and deploys that carries one version. A git tag marks each release.
- **Not ready:** a table whose `get_version()` returns 0.0.0. The table holds no config yet (`contracts/table.md`, *Getters*). The backend and the web client never report a version mismatch for a table that is not ready.
- **Out of date:** a table whose contract MAJOR.MINOR is not equal to the MAJOR.MINOR of the backend. A table that is not ready is never out of date.
- **Upkeep interface:** the part of the contract interface of GameTable that the backend uses to send a Timeout and to find an out-of-date table: the Timeout message, the upkeep getter, the upkeep event and the version getter `get_version`. The upkeep getter and the upkeep event give the player on turn, the turn deadline and the round id. The version getter gives MAJOR, MINOR and PATCH. `contracts/table.md` sets their names and fields.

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

### Release and PATCH

Serves intents 1 and 2.

- A release that keeps MAJOR.MINOR increases PATCH by 1.
- A release that increases MAJOR or MINOR sets PATCH to 0.
- A git tag marks each release. The tag name is `v` followed by the version, for example `v0.3.1`.

### Contract version

Serves intent 3.

1. The deploy of GameLobby sets the version in the data of the lobby. The deploy script reads the version from `version.json`.
2. When GameLobby deploys a GameTable, it writes its own version into the config of the `InitTable` of the new table (`contracts/table.md`, *Init*).
3. GameLobby and GameTable each have a getter `get_version` that returns MAJOR, MINOR and PATCH as three integers. The getter of GameTable is part of the upkeep interface, so its layout never changes (see *Timeout across versions*).

So a table always carries the version of the lobby that deployed it. A client reads the version of each table through its getter.

A contract does not check the version of a different component. The backend and the web client do the checks.

### Backend and web client version

Serves intent 3.

- The build of the backend embeds the version from `version.json` as a constant.
- The build of the web client embeds the version from `version.json` as a constant.
- The backend sends its version in the first message of each WebSocket to a browser.

### Checks of the backend

Serves intent 3.

1. Before the backend serves a table, it reads the version of the table through the getter.
2. When the version is 0.0.0, the table is not ready. The backend reports the table as not ready to the browser. It reports no out-of-date state and sends no table state. It keeps no table object for the table. A table with no config has no turn, so it needs no Timeout.
3. Else, when the contract MAJOR.MINOR equals the MAJOR.MINOR of the backend, the backend serves the table.
4. Else the table is out of date. The backend reports the table as out of date to each browser of the table. For an out-of-date table, the backend sends each Timeout (see *Timeout across versions*) and stops each other service. It sends no table state to a browser, only the out-of-date report.

### Timeout across versions

Serves intent 3 and principle 9.

- The upkeep interface never changes across versions. Its names, its opcodes, its fields and the order of its fields stay the same in each version.
- The backend sends a Timeout to a table of each version, also to an out-of-date table. So an idle player never stops the game of an out-of-date table.
- For an out-of-date table, the backend reads only the upkeep interface. It reads no other getter and no other event of that table.
- The Timeout is the one exception to the compatibility check of intent 3.

### Checks of the web client

Serves intent 3.

1. The web client reads the version of the backend from the first message of each WebSocket: the WebSocket of each table and the console channel.
2. The web client reads the version of the table through the getter.
3. When the version of the table is 0.0.0, the table is not ready. The web client reports the table as not ready. It reports no mismatch and no out-of-date state, and it sends no message for the player to that table (`demo.md`, *Table not ready*).
4. Else, when a MAJOR.MINOR value is not equal to the MAJOR.MINOR of the web client, the web client reports the mismatch to the player. It sends no message for the player to that table.

### Backend API schema

Serves intents 2 and 4.

- The file `packages/backend-api/schema.json` holds the backend API schema. It is a JSON Schema of draft 2020-12.
- The schema describes each request and each message of the backend API: the relay messages, the state messages and the console messages.
- The hash of the backend API schema is the SHA-256 of the canonical JSON of the schema, in lower-case hex. The canonical JSON is the JSON text with the keys of each object in sorted order and no white space. So a change of only the white space or of the key order does not change the hash.
- The TypeScript types of the backend API, in the backend and in the web client, follow the schema. A build step generates them from the schema, or a test checks them against the schema.

### CI check

Serves intents 2, 3 and 4.

- CI computes one hash of the ABI of each production contract, from the output of the Acton build.
- CI computes one hash of the backend API schema.
- CI computes one hash of the layout of the upkeep interface, from the ABI of GameTable. The hash covers the Timeout message, the upkeep getter, the upkeep event and the version getter.
- `version.json` stores each hash together with the version.

The file `version.json` is at the root of the repo. It has two fields. The field `version` holds MAJOR.MINOR.PATCH. The field `hashes` holds one hash for each of the keys `GameLobby`, `GameTable`, `upkeep` and `backend`. The key `upkeep` is the hash of the layout of the upkeep interface. The key `backend` is the hash of the backend API schema.

The ABI of GameTable holds each part of the upkeep layout. The ABI lists the emitted events, and it gives the return type of each getter as a type index. So CI builds the layout from the ABI of GameTable alone. The layout holds these parts:

- The Timeout message: its opcode and its fields.
- The UpkeepState struct: its fields, and its entry in the list of emitted events.
- The name, the parameters and the return type of `get_upkeep_state`.
- The name, the parameters and the return type of `get_version`.

CI writes each type in full, not as a type index. So a type index that moves because an unrelated type enters the ABI does not change the hash.

CI compares `version.json` at HEAD with `version.json` at the base commit of the change. A push can hold several commits, and GitHub runs CI one time on the last commit. A comparison with the parent commit can miss an interface change in an earlier commit of the push.

CI finds the base commit in this way:

- On a push, the base commit is the commit before the push (`github.event.before`). For a new branch, this value is the all-zero SHA. Then the base commit is the merge base of HEAD with `origin/dev`, or with `origin/main` when `origin/dev` does not exist. After a force push, the commit before the push can be absent from the clone. Then the base commit is the merge base of HEAD with `origin/main`. CI prints the base commit and the reason.
- On a pull request, the base commit is the base commit of the pull request.
- On a local run with no base commit given, the check uses the parent commit of HEAD.

CI fetches the full history, so that it can read the base commit. CI reads the file with `git show <base>:version.json`. When the base commit has no `version.json`, only case 1 below applies. When CI cannot read the base commit, the check fails with exit code 2. It never passes with no comparison.

CI fails in each of these cases:

1. A computed hash is not equal to the hash that `version.json` stores.
2. A hash in `version.json` is not equal to the same hash in the base commit, and neither MAJOR nor MINOR in `version.json` is greater than in the base commit.
3. The hash of the layout of the upkeep interface in `version.json` is not equal to the same hash in the base commit.

So after the first release, a developer who changes an interface must increase MAJOR or MINOR and store the new hash in the same commit.

**Before the first release.** CI first checks whether the repo has a release tag, with `git tag --list 'v*'`. CI fetches the tags for this check. When no release tag exists, these rules apply (intents 2 and 4):

- CI checks the form of the version (`^[0-9]+\.[0-9]+\.[0-9]+$`) and runs case 1.
- CI does not run case 2 and case 3. So an interface change keeps the version, and the developer stores only the new hash.
- CI prints that no release tag exists and that it skips case 2 and case 3.

No table of an earlier release exists before the first release. So a change of the upkeep layout breaks no Timeout across versions.

TestGameTable is not a production contract. CI computes no hash for it.

## Acceptance criteria

- [ ] A test runs the CI check on a fixture with no release tag, in which the ABI hash of GameTable changes, `version.json` stores the new hash and the version stays the same. The check passes. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture with no release tag, in which the layout of the upkeep interface changes, `version.json` stores the new hashes and the version stays the same. The check passes. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture with no release tag, in which a computed hash is not equal to the hash that `version.json` stores. The check fails. (intent 4)
- [ ] A test runs the CI check on a fixture with no release tag, in which the version is `0.1`. The check fails. (intents 1 and 4)

- [ ] The version in `version.json` matches the pattern `^[0-9]+\.[0-9]+\.[0-9]+$`. A CI test checks this. (intent 1)
- [ ] The CI check never writes to `version.json`. (intent 1)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which the ABI hash of GameTable changes and neither MAJOR nor MINOR increases. The check fails. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which the backend API hash changes and neither MAJOR nor MINOR increases. The check fails. (intents 2 and 4)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which an ABI hash changes and MINOR increases. The check passes. (intent 4)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which an ABI hash changes, MAJOR increases and MINOR goes back to 0. The check passes. (intent 4)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which a force push removes the commit before the push from the clone. The check compares `version.json` at HEAD with `version.json` at the merge base of HEAD with `origin/main`. The absent commit alone does not make the check fail. (intent 4)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which the layout of the Timeout message changes and MINOR increases. The check fails. (intent 3)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which the layout of the upkeep getter changes and MINOR increases. The check fails. A fixture in which the layout of the upkeep event changes gives the same result. (intent 3)
- [ ] A test runs the CI check on a fixture with the release tag `v0.1.0`, in which the name or the return type of `get_version` of GameTable changes and MINOR increases. The check fails. (intent 3)
- [ ] A CI test on a release tag checks that the tag name is `v` followed by the version in `version.json`. (intent 1)
- [ ] A CI test on a release tag checks that the PATCH of the new tag is greater than the PATCH of the previous tag when MAJOR.MINOR is equal. (intent 2)
- [ ] A CI test on a release tag checks that the PATCH of the new tag is 0 when its MAJOR or its MINOR is greater than in the previous tag. (intent 2)
- [ ] A test deploys GameTable through GameLobby. The getter of the table returns the version of the lobby. (intent 3)
- [ ] A backend test gives the table object a table whose MINOR is lower than the MINOR of the backend. The backend reports the table as out of date and sends no table state to a browser. After the turn deadline, the backend sends a Timeout to that table. (intent 3)
- [ ] A web client test gives the web client a table whose `get_version()` returns 0.0.0. The lobby list entry and the table page of that table show the table state "not ready". The page shows no `-1 VersionMismatch` and no out-of-date report. Join, Leave, Shoot, Pass, Deposit and Withdraw of that table are disabled, and each hint shows "The table is not ready yet." The chain connection records no message. (intent 3)
- [ ] A web client test gives the web client a backend version with a different MINOR. The web client reports the mismatch and sends no message to the table. (intent 3)
