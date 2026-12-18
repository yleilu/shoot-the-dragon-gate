---
title: Repository
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/testing]]"
  - "[[docs/specs/demo]]"
  - "[[docs/specs/versioning]]"
---

# Repository

## Requirements

### Purpose
This spec sets the layout of the repo and the toolchain.

### Intent
1. The repo must use the approved layout: contracts/ holds one Acton project, apps/ holds the backend and the web client, and packages/ holds shared JS code.
2. The contracts must build and test with Acton, pinned to one version in Acton.toml.
3. JS code must use Bun workspaces.
4. CI must run the contract tests, coverage and mutation testing on each push.

## Design

### Layout

Serves intent 1.

```
shoot-the-dragon-gate/
  contracts/          Acton project (Tolk)
    Acton.toml        pins Acton 1.2.1
    contracts/        GameLobby, GameTable, TestGameTable, shared modules
    jetton/           official jetton v2.1 (MIT), copied unchanged
    tests/            *.test.tolk
    scripts/          deploy scripts
    wrappers/         Tolk wrappers that Acton generates
  apps/
    backend/          Cloudflare Worker + Durable Objects (later)
    web/              web client and demo console (later, see docs/specs/demo.md)
  packages/
    ci-checks/        CI check scripts (TypeScript, bun test)
    contracts-ts/     TS wrappers that Acton generates, shared by backend and web (later)
  docs/
  README.md
  package.json        root of the JS workspace
```

- A folder marked "later" exists only after its work starts. The repo has no empty placeholder for it.
- `contracts/jetton/` holds the files of the official jetton v2.1 with no change. It keeps the MIT license file of that source. `docs/specs/contracts/jetton.md` sets how the table uses the jetton.
- Tolk requires the entry points and the getters of a contract in the contract file. So a shared module in `contracts/contracts/` holds no entry point and no getter.
- TestGameTable lives in `contracts/contracts/` and is a test build only (principle 3, `docs/specs/contracts/test-table.md`).

### Acton

Serves intent 2.

- `contracts/Acton.toml` pins Acton 1.2.1.
- `contracts/Acton.toml` holds the import mapping `jetton = "jetton"`, so the contracts can import the jetton folder.
- A developer runs each Acton command in `contracts/`, for example `acton test`.
- Acton installs to `~/.acton/bin`. With `ACTON_NO_MODIFY_PATH=1`, the installer changes no shell profile. Then the developer adds `~/.acton/bin` to `PATH` by hand.
- `acton wrapper --ts` creates the TS wrappers. It needs Node through `npx`.
- `acton new` creates a CI workflow and an `AGENTS.md`. GitHub Actions reads workflows only from `.github/workflows/` at the root of the repo. So the CI workflow of the repo lives there, not in `contracts/`.

### JS workspace

Serves intent 3.

- The root `package.json` declares the Bun workspaces `apps/*` and `packages/*`.
- The root `package.json` exists also before `apps/` exists. The CI check scripts in `packages/ci-checks/` need it.
- The root `package.json` pins one Bun version in its `packageManager` field, in the form `bun@<version>`. CI installs the Bun version of that field.
- `contracts/` is not a member of the Bun workspace. Acton builds and tests it.
- The backend deploys with the Cloudflare CLI `cf`, not `wrangler`. `cf` needs Node 22.

### CI

Serves intent 4 and principle 8.

CI runs on GitHub Actions, on each push. It runs these checks in `contracts/`, with no human step:

1. `acton test`.
2. Coverage of the contract tests.
3. Mutation testing of the contracts.

A failed check makes the CI run fail. `docs/specs/testing.md` sets the thresholds for coverage and for mutation testing. `docs/specs/versioning.md` sets the version check of CI.

## Acceptance criteria

- [ ] `contracts/Acton.toml` exists and pins Acton 1.2.1. (intents 1 and 2)
- [ ] Each top-level folder of the repo, other than a folder whose name starts with `.`, is `contracts`, `apps`, `packages` or `docs`. A CI test checks this. (intent 1)
- [ ] `acton test`, run in `contracts/`, runs the contract tests and passes. (intent 2)
- [ ] The root `package.json` declares the workspaces `apps/*` and `packages/*`, and its `packageManager` field pins one Bun version. `bun install` at the root succeeds. (intent 3)
- [ ] A workflow in `.github/workflows/` runs on each push. It runs `acton test`, coverage and mutation testing. (intent 4)
- [ ] A push with a failing contract test makes the CI run fail. (intent 4)

## Open questions

- Does the repo keep the `AGENTS.md` that `acton new` creates?
