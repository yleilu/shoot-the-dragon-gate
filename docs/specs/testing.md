---
title: Testing
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/principles]]"
  - "[[docs/specs/repository]]"
  - "[[docs/specs/contracts/test-table]]"
  - "[[docs/specs/gameplay/round]]"
  - "[[docs/specs/gameplay/table-flow]]"
  - "[[docs/specs/gameplay/money]]"
---

# Testing

## Requirements

### Purpose
This spec sets how the tests prove each intent (principle 4) with no human step (principle 8).

### Intent
1. The tests must cover four layers: a rule table (each win and loss case), the table flow (seats, turns, pots, leave), the money flow (deposit, withdraw, refund) and invariants.
2. The name of each test must hold the id of the intent that it tests, in the form `<spec>#<n>`, for example `round#3`. CI must fail when an intent of a spec has no test.
3. A rule test that plays a round must set the cards through the `SetNextCards` message of TestGameTable. A test of a pure rule function needs no cards. A test of GameTable must set the random seed. In CI, each fuzz test must use a fixed seed.
4. The invariant fuzz tests must play many random games and check principle 2 (money is conserved) after each step.
5. For the game contracts (not the copied jetton), CI must fail when line coverage is below 100%, branch coverage is below 90%, or the share of killed mutants at the critical and major levels is below 90%.

## Design

### Terms

- **Game contracts:** the contracts in `contracts/contracts/`: GameLobby, GameTable, TestGameTable and their shared modules. The copied jetton in `contracts/jetton/` is not a game contract.
- **Intent id:** the text `<spec>#<n>`. `<spec>` is the file name of the spec with no folder and no `.md`, for example `round` for `docs/specs/gameplay/round.md`. `<n>` is the number of the intent.
- **Rule test:** a test of the rule table layer.
- **Fuzz test:** a test that Acton runs many times with random inputs (`@test.fuzz`).

### Test layers

Serves intent 1.

The contract tests are in `contracts/tests/`. Each layer has a group of test files. The name of each file in a group starts with the name of the layer. A group can hold more than one file, and each file holds one topic, for example `flow-seats.test.tolk` and `flow-timeout.test.tolk`. Each test file has fewer than 500 lines.

| Layer | Files | Holds |
|---|---|---|
| Rule table | `rules*.test.tolk` | One test for each win case and each loss case of `gameplay/round.md`: adjacent gates, a hit card between the gates, outside the gates, on a post, and each high or low case of equal gates. The file `rules-unit.test.tolk` holds the tests of the pure rule functions of `rules.tolk`. |
| Table flow | `flow*.test.tolk` | Seats, turns, pots and Leave of `gameplay/table-flow.md`, and the Timeout of `gameplay/round.md`. |
| Money flow | `money*.test.tolk` | Deposit, Withdraw and the refund path of `gameplay/money.md` and `contracts/jetton.md`. |
| Invariants | `invariants*.test.tolk` | The fuzz tests of *Invariant fuzz tests*. |

A test of a different spec, for example `contracts/lobby.md`, goes in a file named after that spec.

### Intent ids in test names

Serves intent 2 and principle 4.

- The name of each test holds at least one intent id. A test of two intents holds both ids.
- A check script reads a list of specs from its config file. The list holds each spec in `docs/specs/`.
- The check script reads the intents of each spec in the list. It then reads the test names of each test file in the repo: the contract tests, the backend tests and the web client tests.
- The check script fails when an intent of a spec in the list has no test name that holds its intent id.
- The check script fails when two specs have the same `<spec>` name.
- CI runs the check script on each push. A failed check makes the CI run fail.

### Cards and seeds

Serves intent 3 and principle 5.

- A rule test runs on TestGameTable. Before the round, the test sends `SetNextCards` with the gate cards and the hit card (see `contracts/test-table.md`).
- A test of GameTable calls `testing.setRandomSeed(seed)` before it acts. This call fixes the seed of the emulator.
- `contracts/Acton.toml` sets one fixed seed for each fuzz test in `[test.fuzz] seed`. So `acton test` uses the same seed locally and in CI. `acton test --fuzz-seed <seed>` can set a different seed for a local run.

### Invariant fuzz tests

Serves intent 4 and principle 2.

1. A fuzz test deploys a table and plays a random game. Each step is one random action: a jetton deposit, a Join, a Shoot, a Pass, a Leave or a Withdraw of a random player, or a Timeout of the maintainer.
2. After each step, the test reads the player balances and the pot through the getters of the table.
3. The test checks that the sum of all player balances and the pot equals the accepted deposits less the withdrawn amount.
4. A step that the table rejects must also leave this sum unchanged (principle 6).

### Coverage

Serves intent 5.

- CI runs coverage in `contracts/` one time for each test file in `contracts/tests/`, except the files of the next item. Each run tests one file with `acton test --coverage --coverage-format text --coverage-file <report>`, so each run writes its own text report.
- The coverage runs do not include the invariant fuzz tests (`invariants*.test.tolk`). These tests still run in the `acton test` step with no coverage, and in mutation testing.
- The coverage runs do not include the tests in `contracts/jetton/`. `acton test --exclude` replaces the `[test] exclude` list of `Acton.toml`. So a run that sets `--exclude` must also exclude `jetton/**`.
- The coverage check reads all the reports and merges them before it checks the thresholds. A line counts as covered when at least one report covers it. A branch outcome of a line counts as covered when at least one report has a hit for it.
- The coverage check reads the line coverage and the branch coverage of each game contract (GameTable, TestGameTable and GameLobby) separately from the merged result. It ignores the files in `contracts/jetton/`.
- **Files of a contract.** The files of a game contract are its contract file and each file of its import closure in `contracts/contracts/`. A shared module counts in each contract that imports it, with its merged coverage. For example, `fees.tolk` counts in GameTable, TestGameTable and GameLobby, and `test-cards.tolk` counts only in TestGameTable. A file outside `contracts/contracts/` (the copied jetton, the standard library, generated code) counts in no contract.
- CI fails when one game contract has a line coverage below 100% or a branch coverage below 90%. The coverage check reports the line coverage and the branch coverage of each game contract in the log of the CI run.

Reason for one run for each file: with `--coverage`, the memory of Acton 1.2.1 grows with the test work of one run. A run of all test files needs about 24.5 GB at its peak. The `ubuntu-latest` runner has 16 GB, so GitHub stops the job. Under coverage, the invariant fuzz tests alone need about 12.5 GB. Each other test file needs at most about 2.4 GB.

### Mutation testing

Serves intent 5.

- CI runs `acton test --mutate --mutate-contract <Name> --mutation-levels critical,major` in `contracts/` one time for each game contract.
- The mutator also reports surviving mutants in shared code that the named contract does not call. These mutants are noise. CI excludes them from the result of that contract, with the rule below.
- **Reachable functions.** CI reads the import closure of the contract file. The roots are `onInternalMessage`, `onBouncedMessage` and each `get fun` of the contract file. A function is reachable when the body of a reachable function holds its name as a whole word. A call holds the name. A function that a body passes as a value holds it too. The search reads names, not types. So the result can hold too many functions, but never too few.
- **Excluded survivors.** A surviving mutant does not count, neither as killed nor in the total, in two cases. In the first case, its source path is in the copied jetton. In the second case, its line is inside a function that the contract does not reach. A survivor outside every function counts. A killed mutant always counts.
- CI runs one mutation job for each game contract (GameTable, TestGameTable and GameLobby). Each job runs after the main checks pass.
- CI reports the share of killed mutants of each game contract in the log of the CI run. The report line also states the number of excluded survivors.
- CI fails when the share of killed mutants of a game contract is below 90%.

### Exceptions to full automation

Serves principle 8.

None. Each check of this spec runs in CI with no human step.

## Acceptance criteria

- [ ] `contracts/tests/` holds at least one file for each of the patterns `rules*.test.tolk`, `flow*.test.tolk`, `money*.test.tolk` and `invariants*.test.tolk`. A CI test checks this. (intent 1)
- [ ] Each test file in `contracts/tests/` has fewer than 500 lines. A CI test checks this. (intent 1)
- [ ] The files `rules*.test.tolk` hold at least one test for each win case and each loss case of `gameplay/round.md` intents 1, 2 and 3. (intent 1)
- [ ] The check script fails on a fixture spec with an intent that no test name cites. It passes when a test name holds that intent id. (intent 2)
- [ ] The check script ignores a fixture spec that is not in its list. (intent 2)
- [ ] The list of the check script holds each spec in `docs/specs/`. (intent 2)
- [ ] The check script, run on the repo in CI, passes. (intent 2)
- [ ] A CI test searches the files `rules*.test.tolk`, except `rules-unit.test.tolk`. Each test in them sends `SetNextCards`. (intent 3)
- [ ] A CI test searches the contract tests. Each test that deploys GameTable calls `testing.setRandomSeed`. (intent 3)
- [ ] `contracts/Acton.toml` holds `[test.fuzz] seed`. Two runs of `acton test` give the same result. (intent 3)
- [ ] A mutant that changes the amount of one balance move fails at least one invariant fuzz test. (intent 4)
- [ ] The coverage check fails on a fixture text report with 99% line coverage of a game contract. It passes with 100% line coverage and 90% branch coverage. (intent 5)
- [ ] On fixture text reports, the merged total of all game contracts has 100% line coverage and at least 90% branch coverage, but one game contract has a branch coverage below 90%. The coverage check fails and names that contract. (intent 5)
- [ ] On a fixture import closure, the coverage check counts a shared module in each contract that imports it, and counts a file that only TestGameTable imports in no other contract. (intent 5)
- [ ] The coverage check ignores a fixture text report line of a file in `contracts/jetton/`. (intent 5)
- [ ] The coverage check merges two fixture text reports. A line that only one report covers counts as covered. A branch outcome that only one report hits counts as covered. (intent 5)
- [ ] No coverage run in CI includes a file `invariants*.test.tolk`. A CI test checks this. (intent 5)
- [ ] The mutation check fails on a fixture result with 89% killed mutants. It passes with 90%. (intent 5)
- [ ] The log of the CI run shows the share of killed mutants of each game contract, and the number of excluded survivors. (intent 5)
- [ ] On a fixture result, a surviving mutant in the jetton copy and a surviving mutant in a function that the contract does not reach change neither the killed count nor the total. A surviving mutant outside every function counts in the total. (intent 5)

## Open questions

- Can an Acton test set the emulator time? The Timeout tests need it (principle 5).
- How does the check script read the intents of a spec?
- Can the name of a Tolk test hold the character `#`?
