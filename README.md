# Shoot the Dragon's Gate

Shoot the Dragon's Gate (射龍門) is an In-Between card game on TON. The contracts are in Tolk. They decide each game result and each balance change on-chain. In a browser console, one person plays the full game on a simulated chain, with no network and no backend.

![The table page of the test console: Alice is on turn with the gate cards 3 and 9, a bet of 3 DGS and the chance of each outcome](docs/assets/table-round.png)

## Run the demo

You need [Acton](https://ton-blockchain.github.io/acton/docs/) 1.2.1 and [Bun](https://bun.sh) 1.4.5 on your `PATH`.

```sh
cd contracts && acton build && cd ..
bun install
bun run --cwd apps/web dev
```

Open http://localhost:5173. The console starts a `@ton/sandbox` chain in the browser tab. It deploys the jetton, GameLobby and one test table, and it funds five player wallets.

To play one round:

1. On the lobby page, click **Open** on the row "Test table".
2. On the rows of two players, click the wallet amount, type 50 and click **Deposit**.
3. Click **Join** on both rows.
4. On the on-turn card, set a bet and click **Shoot**, or click **Pass**.

### Local demo with the backend

The local demo runs the console in testnet mode against the backend and a `@ton/sandbox` chain, all on your machine. You need no testnet TON and no wallet of your own. You need [Acton](https://ton-blockchain.github.io/acton/docs/) 1.2.1, [Bun](https://bun.sh) 1.4.5 and Node 22 for `cf`.

Setup, one time:

```sh
bun install
```

Start the local demo:

```sh
bun run demo:local
```

When `contracts/build` holds no output of the Acton build, the command runs `acton build` first. Then it starts the toncenter adapter with the sandbox chain, the backend in workerd through `cf dev`, and the console. When all three are ready, it prints the URL of the console: http://127.0.0.1:4180. Ctrl-C stops all three, and so does a close of the terminal.

The five player wallets already hold TON and DGS, and the maintainer wallet holds TON for Timeouts. The status bar names the chain "local sandbox". The backend sends each Timeout from the maintainer wallet, as on TON testnet. The fixed keys of these wallets are public in the repo, in [`packages/sandbox-toncenter/test-keys.json`](packages/sandbox-toncenter/test-keys.json), and they hold funds only on the local sandbox chain.

The local demo uses the ports 8780, 8781 and 4180, so it can run at the same time as the full-stack test.

## The game

A table keeps one pot. Each seated player pays one blind into each pot. The table charges it at the start of the first turn of that player in the pot.

On each turn, the table draws two gate cards. The ace is the lowest rank and the king is the highest rank.

| Gate cards | The player on turn | Result of the hit card |
|---|---|---|
| Adjacent ranks, for example 5 and 6 | has no move | The turn passes. The ace and the king are not adjacent. |
| Different ranks | sends Shoot with a bet, or Pass | Between the gates: win 1× the bet. Outside the gates: lose 1× the bet. On a gate rank (a post): lose 2× the bet. |
| Equal ranks | sends Shoot with a bet and High or Low, or Pass | Correct side: win 1× the bet. Wrong side: lose 1× the bet. Same rank: lose 3× the bet. |

These limits apply to each Shoot:

- The bet is at least one blind and at most the pot.
- The player balance covers the worst loss: 2× the bet, or 3× the bet on equal gates.

A Pass moves no money. When the pot is less than the number of seated players × blind, the pot ends and a new pot starts at once.

Two rules stop one player from blocking the game:

- **Idle player.** After the turn time expires, only the maintainer can send Timeout. A Timeout has the effect of a Pass. At the second Timeout in a row, the player also loses the seat.
- **Short balance.** When a turn starts and the balance is less than one blind, the table skips the turn. At the next turn of that player with a short balance, the table removes the seat.

The rules are in [`docs/specs/gameplay/`](docs/specs/gameplay/).

## Contract design

```mermaid
flowchart TB
    P["Player wallets"]
    L["GameLobby"]
    T["GameTable: seats, balances, pot, turn"]
    TW["Table jetton wallet"]
    MT["Maintainer"]
    C["Clients"]

    P -- "OpenTable" --> L
    L -- "deploys" --> T
    P -- "Join, Leave, Shoot, Pass, Withdraw" --> T
    P -- "deposit: jetton transfer" --> TW
    TW -- "transfer notification" --> T
    T -- "withdraw: AskToTransfer" --> TW
    TW -- "jettons" --> P
    MT -- "Timeout with round id" --> T
    T -. "events and getters" .-> C
```

| Part | Does | Never does |
|---|---|---|
| GameLobby | Checks the table parameters and deploys one GameTable for each `OpenTable`. A refused open or a bounced deploy returns the funds to the opener. | Holds a player jetton. |
| GameTable | Keeps the seats, the balances, the pot and the turn. Runs each check of each message. Sends an event for each change. | Accepts a seat list, a balance or a result from a message. |
| Table jetton | Moves jettons between wallets for a deposit and a withdraw. | Moves money inside a table. |
| Maintainer | Sends a Timeout when the turn time of a table expires. Pays the gas of each Timeout. | Moves a jetton, changes a balance or changes a result. |

### Jetton flow

- **Wallet discovery.** At its start, the table asks the jetton master for its table wallet address (TEP-89). The table accepts the answer only from the jetton master, and only one time.
- **Deposit.** A player sends a TEP-74 transfer to the table with a forward TON amount above 0. The table credits a deposit only for a transfer notification from its own table wallet.
- **Bets.** A blind, a bet and a result move amounts inside the table storage. They send no jetton transfer.
- **Withdraw.** Only a player with no seat can withdraw. The table removes the amount from the balance and sends `AskToTransfer` to its table wallet. When that transfer bounces, the table adds the amount back to the balance.

After each message, the sum of all player balances and the pot equals the accepted deposits less the withdrawn amounts.

### The maintainer and the Timeout

The table stores one maintainer address. A Timeout holds the round id. The table accepts a Timeout only when all three checks pass:

1. The sender is the maintainer.
2. The round id is the current round id.
3. The turn time is expired.

A Timeout that fails a check changes nothing. A wrong or hostile maintainer can send no Timeout, an early Timeout or an old copy. The table refuses the early Timeout and the old copy. So the maintainer chooses only when to send, and the contract decides the effect.

In the console, a simulated maintainer in the chain connection sends each Timeout. The page has no control that sends a Timeout. A backend on Cloudflare Workers that sends each Timeout on testnet is planned for [M4](docs/milestones/m4-backend-and-testnet.md).

The design is in [`docs/specs/architecture.md`](docs/specs/architecture.md), [`docs/specs/contracts/`](docs/specs/contracts/) and [`docs/specs/gameplay/`](docs/specs/gameplay/).

## The test console

The console is in [`apps/web`](apps/web): React, Vite, Tailwind CSS 4, shadcn/ui and Jotai. One person controls five player wallets from one page. The console runs the contract code from the output of `acton build`, in `@ton/sandbox` in the browser. It uses no network and no backend.

![The lobby page: the table list, the Open a table form and the player wallets with their faucet buttons](docs/assets/lobby.png)

The table page has three test controls:

- **Next cards…** sets the cards of the next round on the test table (a TestGameTable). The presets Inside, Post, Equal and Adjacent show each rule on demand.
- **+10 s** and **+60 s** move the chain time forward, for example past the turn deadline. The simulated maintainer then sends the Timeout.
- **Faucet** buttons add TON and DGS to a player wallet, and TON to the maintainer wallet.

Each refused action shows a reaction next to its control: the error code and its name, a why line and a fix line. A refused action changes nothing.

![A Join from Dave, who has a table balance of 0, is refused with 1203 JoinBelowBlind, with the why line and the fix line](docs/assets/join-refused.png)

The page reads the game state only from the events and the getters of the contracts. The console decides no result. The console spec is [`docs/specs/demo.md`](docs/specs/demo.md).

## Known risks

Each known security limit has a fix for a production version.

- **The game pauses when the maintainer stops.** Only the maintainer sends a Timeout. The planned backend runs on the free plan of Cloudflare Workers, which stops at a daily limit. When the backend stops, the turn of an idle player does not end, and the game of that table pauses. No balance and no result changes. A player who is not on turn can still Leave, and a player with no seat can still Withdraw. On the free plan, the backend gets about 29 object-hours each day. Each table with an active browser tab is one object, and the console in use is one more. So a demo with the console and 1 table can run about 14 hours each day. A browser tab is idle while it is hidden, or after 5 minutes with no input. An idle tab costs no more than a closed tab. With no active browser tab, the backend reads a table only at a turn deadline that it knows or at a message that it relays. So a message that does not go through the backend can also pause the game, until the next active browser tab. Fix for a production version: run the maintainer on a plan with no daily limit. Add a second backend instance as a standby, and an alert for a missed Timeout.
- **The testnet console keeps test keys in the browser.** In testnet mode, the console stores the private keys of its 5 test player wallets in the `localStorage` of the browser, so that the wallets stay the same after a reload. A script on the page or a person with access to the browser can read them. The lobby page warns that these keys are test keys that must never hold real money, and it can export and clear them. Fix for a production version: each real player uses an own wallet, for example through TON Connect, and signs each message there. The console never holds a key.
- **A table can freeze when its storage fee uses its TON.** A table starts with almost no TON, and each transaction takes the storage fee of the table from its TON balance. When a table gets few messages for a long time, the chain can freeze it. Then no player can withdraw a balance. Fix for a production version: the opener sends a TON reserve with the open of the table, and the table keeps it with `raw_reserve`, so the reserve pays the storage fee.
- **A table can stay without its jetton wallet.** At the open, the table asks the jetton master once for the address of its jetton wallet. The open TON covers the reply, but the wallet discovery has no retry. When the reply never arrives, the table never learns its jetton wallet. The table list of the lobby never names that table, the console sends no deposit to it, and the opener gets no excess TON back. Fix for a production version: a message that each sender can send while the table wallet is not known, so that the table asks the jetton master again.
- **A validator can predict the cards.** The table draws each card with the on-chain `random()`, and a validator can predict its result. Fix for a production version: a commit-reveal seed. Each seated player commits a hash of a secret, and the table mixes the revealed secrets into the seed.
- **A withdraw can lose jettons in the second jetton step.** The table wallet can accept the transfer of a withdraw. Then the step in the jetton wallet of the player can fail. Then the jettons stay in the table wallet, the table never learns of the failure, and the player loses them. The minimum TON of a Withdraw makes this rare. Fix for a production version: a table wallet that sends a message to the table when that step bounces. With that message, the table adds the amount back to the balance of the player.

## How the repo proves the rules

The [principles](docs/principles.md) hold the rules that never change. The [specs](docs/specs/) hold the agreed designs. Each spec intent has an automated test (principle 4).

| Principle | Rule |
|---|---|
| 1 | The contract is the only authority. |
| 2 | Money is conserved. |
| 3 | Test code never ships. |
| 4 | Every rule has a test. |
| 5 | Tests are deterministic. |
| 6 | A failed action changes nothing. |
| 7 | Known risks are written down. |
| 8 | Full automation. |
| 9 | An idle player never stops the game. |

### Tests

- **Contract tests** are in [`contracts/tests/`](contracts/tests/), in four layers: the rule table (`rules*`), the table flow (`flow*`), the money flow (`money*`) and the invariants (`invariants*`).
- **Card control.** A rule test sets the cards through `SetNextCards` of TestGameTable. A test of GameTable sets the random seed. The fuzz tests use the fixed seed in `contracts/Acton.toml`.
- **Invariant fuzz tests** play random games and check after each step that money is conserved.
- **Intent ids.** The name of each test holds the id of the intent that it tests, for example `round#3`. The intent check fails when an intent of a spec in its list has no test.
- **Browser tests** in [`apps/web/e2e/`](apps/web/e2e/) drive the console with Playwright, with each request outside the local server blocked. They play a full game, check each rule of the round and the table flow, and check each misuse case of the console.

Run the checks:

| Check | Command | Pass |
|---|---|---|
| Contract tests | `cd contracts && acton test` | Exit code 0 |
| Coverage | `bun run coverage-runs`, then `bun run coverage-check contracts/build/coverage` | Exit code 0 |
| Mutation testing of GameTable | `cd contracts && acton test --mutate --mutate-contract GameTable --mutation-levels critical,major --mutation-session-id local`, then, at the root, `bun run mutation-report --gate --contract-file contracts/contracts/GameTable.tolk contracts/build/mutation-sessions/local.jsonl` | Exit code 0 |
| TypeScript tests | `bun run web:test` and `bun run checks:test` | Exit code 0 |
| Type check | `bun run typecheck` | Exit code 0 |
| Intent check | `bun run intent-check` | Exit code 0 |
| Browser tests | `cd apps/web && bunx playwright install chromium`, then, at the root, `bun run --cwd apps/web e2e` | Exit code 0 |
| Local demo smoke check | `bun run --cwd apps/web e2e:demo` | Exit code 0 |

The browser tests build the console and serve it on port 4173.

### CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on each push, with no human step:

- **contracts:** `acton build`, `acton test`, the type check and the tests of the check scripts. Then the intent check, the source search, the console search and the jetton hash check. Then the ABI check, the version check and the coverage check.
- **web:** the TypeScript tests, the console build, the search of that build for a fixed test key, and the browser tests.
- **demo:** the smoke check of the local demo, in a checkout with no output of the Acton build. It runs `bun run demo:local`, opens the printed URL, makes one Deposit and stops the command with SIGINT. Then it checks that no process listens on the ports of the local demo.
- **mutation:** one job for each game contract: GameTable, TestGameTable and GameLobby.

CI fails in these cases:

- A game contract has a line coverage below 100% or a branch coverage below 90%.
- The share of killed mutants of a game contract, at the levels critical and major, is below 90%.
- The import closure of GameTable holds test code (principle 3).
- A file in `contracts/jetton/` differs from its hash in `contracts/jetton.sha256`.
- A page component of the console builds a Timeout message.
- The console build for TON testnet holds a fixed test key.

### Versioning

[`version.json`](version.json) holds one version for all components, and one hash for each interface: GameLobby, GameTable and the upkeep interface. The upkeep interface is the Timeout message, the upkeep getter and event, and `get_version`. It never changes across versions, so a maintainer can send a Timeout to a table of each version. The console sends no player action to a table with a different MAJOR.MINOR, and it shows `-1 VersionMismatch`. A table whose version is 0.0.0 holds no config yet. The console shows it as "not ready", not as a mismatch, and sends no player action to it.

Before the first release tag `v0.1.0`, an interface change keeps the version. The CI version check then checks only the form of the version and the hashes. After that tag, an interface change must increase MINOR. The rules are in [`docs/specs/versioning.md`](docs/specs/versioning.md).

## Repository layout

```
contracts/          Acton project (Tolk), pinned to Acton 1.2.1
  contracts/        GameLobby, GameTable, TestGameTable and their shared modules
  jetton/           official jetton v2.1 (MIT), copied unchanged
  tests/            contract tests (*.test.tolk)
apps/
  web/              test console (React, Vite, shadcn/ui, @ton/sandbox)
packages/
  contracts-ts/     TypeScript wrappers that Acton generates
  ci-checks/        CI check scripts (TypeScript, bun test)
docs/
  principles.md     the rules that every spec and all code follow
  specs/            the agreed designs
  milestones/       the work orders M1 to M5
```

## Roadmap

| Milestone | Goal | Status |
|---|---|---|
| [M1](docs/milestones/m1-contract-core.md) | GameTable and TestGameTable play the game rules on the Acton emulator. | Done |
| [M2](docs/milestones/m2-money-and-lobby.md) | Players deposit and withdraw the jetton, and GameLobby opens tables. | Done |
| [M3](docs/milestones/m3-test-console.md) | One person plays a full game in the console, on a simulated chain. | Done |
| [M4](docs/milestones/m4-backend-and-testnet.md) | A backend sends each Timeout on testnet, and the console plays on testnet. | Planned |
| [M5](docs/milestones/m5-readme-and-release.md) | The README states each known risk, and the release `v0.1.0` passes CI. | Planned |
