---
title: Jetton Use
created: 2026-12-18T21:25:00+08:00
tags:
  - spec
  - shoot-the-dragon-gate
type: spec
related:
  - "[[docs/specs/gameplay/money]]"
  - "[[docs/specs/contracts/table]]"
  - "[[docs/specs/repository]]"
---

# Jetton Use

## Requirements

### Purpose
This spec sets how the table uses the official Tolk jetton v2.1 from ton-blockchain/acton-contracts (MIT license).

### Intent
1. GameTable must credit a deposit only for a transfer notification that its own table wallet sends.
2. When the jetton transfer of a Withdraw fails and its bounce returns to GameTable, GameTable must add the amount back to the balance of that player.

## Design

### Terms

- **Jetton master:** the `JettonMinter` contract of the table jetton. The config of the table holds its address (see `contracts/table.md`).
- **Table wallet:** see `gameplay/money.md`. Only the jetton master gives its address to the table.
- **Transfer notification:** the message `TransferNotificationForRecipient` (`0x7362d09c`) that a jetton wallet sends to its owner after it receives jettons.
- **Transfer initiator:** the field `transferInitiator` of a transfer notification: the owner of the wallet that sent the jettons. It is null after a mint.
- **Forward TON amount:** the field `forwardTonAmount` of `AskToTransfer`. The receiving wallet sends a transfer notification only when this value is not 0.
- **Stray jettons:** jettons in the table wallet that no accepted deposit added (principle 2).
- **Withdraw in flight:** a record of a Withdraw whose jetton transfer can still bounce (see `contracts/table.md`, *Storage layout*).

### Source

Serves intents 1 and 2.

- `contracts/jetton/` holds the files of `jetton-v2.1/contracts/` of ton-blockchain/acton-contracts with no change, and the MIT license file of that repo (`repository.md`).
- `contracts/jetton.sha256` holds one SHA-256 hash for each file in `contracts/jetton/`. A CI test checks each file against its hash. So a later change to a copied file fails CI.
- The game contracts import the message structs of `messages.tolk` through the import mapping `jetton = "jetton"` of `contracts/Acton.toml`. The game contracts copy no jetton struct.
- The tests deploy `JettonMinter` and `JettonWallet` from `contracts/jetton/`.

### Wallet discovery

Serves intent 1.

The table learns the address of its table wallet through TEP-89:

1. The lobby sends `InitTable` as the body of the deploy message (`contracts/lobby.md`, *Open a table*). `InitTable` holds the config of the table, with the address of the jetton master. The table accepts `InitTable` only from the lobby of its origin, and only one time (`contracts/table.md`, *Init*).
2. When the table accepts `InitTable`, it stores the config. It sends `RequestWalletAddress` (`0x2c76b973`) to the jetton master with `ownerAddress` set to the table address and `includeOwnerAddress` set to false. The message carries the rest of the TON of `InitTable`.
3. The jetton master replies with `ResponseWalletAddress` (`0xd1735400`).
4. The table accepts the reply only from the jetton master, and only while the table wallet is not known. When `jettonWalletAddress` is not null, the table stores it and sends the event `TableWalletSet`. In the same transaction, the table sends `TableReady` to the lobby of its origin, with no bounce. `TableReady` carries the excess TON of the reply, not to the jetton master (`contracts/table.md`, *Gas and fees*).
5. The lobby sends the event `TableOpened` and returns the excess TON to the opener (`contracts/lobby.md`, *Table ready*).

After the table stores its table wallet, the table rejects each later `InitTable` and `ResponseWalletAddress`. No message of a player can set or change the table wallet.

The wallet discovery has no retry. Only the lobby sends `InitTable`, and only one time for each table. The minimum TON of an `InitTable` covers the reply of the jetton master (see *InitTable TON*). When the reply still does not arrive, the table never learns its table wallet. Then it sends no `TableReady`, the table list of the lobby does not name it (`contracts/lobby.md`, *Table list*), and its pending open expires. A client deposits only after `get_table_wallet()` returns an address.

The README has a heading `## Known risks`. The text under that heading states this limit and the fix for a production version (principle 7). The fix: a message that each sender can send while the table wallet is not known, so that the table sends `RequestWalletAddress` again.

### InitTable TON

Serves intent 1 and `contracts/table.md` intent 3.

The TON of an `InitTable` pays each step of the wallet discovery and the `TableReady` step of the lobby. The steps run in this order:

1. **Init step:** the table handles `InitTable` and sends `RequestWalletAddress`.
2. **Master step:** the jetton master handles `RequestWalletAddress` and sends `ResponseWalletAddress`.
3. **Reply step:** the table handles `ResponseWalletAddress`, sends the event `TableWalletSet` and sends `TableReady`.
4. **Ready step:** the lobby handles `TableReady`, sends the event `TableOpened` and sends `ReturnExcessesBack` to the opener.

The minimum TON of an `InitTable` covers these parts. GameTable computes it at run time from the constants in `fees.tolk` and the fee prices of the chain (`contracts/table.md`, *Gas and fees*):

- The gas of the init step, also the fill of the shoe.
- The forward fee of `RequestWalletAddress`.
- The gas of the master step.
- The forward fee of `ResponseWalletAddress`.
- The gas of the reply step.
- The forward fee of the event `TableWalletSet` and of `TableReady`.
- The gas of the ready step.
- The forward fee of the event `TableOpened`.

The minimum is the sum of these parts times the safety factor 1.5. `fees.tolk` also holds the gas units of the ready step of the lobby, because GameTable computes this minimum. The lobby uses the same minimum in part 2 of the open minimum (`contracts/lobby.md`, *Terms*).

The minimum does not cover the forward fee of `ReturnExcessesBack`. The lobby sends that message with the mode that ignores errors, and the message pays its forward fee from the excess TON. So a failed refund never fails the ready step.

GameTable rejects an `InitTable` with less TON than this minimum with `NotEnoughTon`. The rejected `InitTable` changes nothing (principle 6). In a deploy from the lobby, the bounce returns the TON to the lobby, and the lobby returns it to the opener (`contracts/lobby.md`, *Failed deploy*).

A gas test measures the gas of each step with the jetton master of `contracts/jetton/` and with GameLobby. Each gas constant in `fees.tolk` is not less than the measured gas of its step.

### Deposit

Serves intent 1 and principles 2 and 6.

A player deposits with these steps:

1. The player sends `AskToTransfer` (`0x0f8a7ea5`) to the jetton wallet of the player. `transferRecipient` is the table address. `forwardTonAmount` is more than 0, so the table wallet sends a transfer notification. `sendExcessesTo` is the player address. `forwardPayload` is empty.
2. The table wallet receives the jettons and sends the transfer notification to the table, with no bounce.
3. The table handles the notification:
   - When the sender is not the table wallet, the table rejects the message with `NotTableWallet`. No balance changes.
   - When `transferInitiator` is null, the jettons are stray. The table sends the event `StrayJettons` and changes no balance and no total.
   - Else the table adds `jettonAmount` to the balance of the transfer initiator and to `acceptedTotal`. It sends the events `DepositAccepted` and `BalanceChanged`. It returns the excess TON to the transfer initiator.

The table reads no field of the forward payload. So no payload can credit a different player.

The notification has no bounce. So a throw after the sender check would keep the jettons in the table wallet and credit nobody. After the sender check, the handler has no check that can fail. The forward TON amount must cover the gas of this handler (see *Open questions*).

A transfer with a forward TON amount of 0 sends no notification. Its jettons are stray.

### Withdraw transfer

Serves intent 2 and `gameplay/money.md` intent 2.

After the checks of `contracts/table.md` pass, the table does these steps in one message:

1. It removes the amount from the balance of the player and adds it to `withdrawnTotal`.
2. It takes the query id `nextQueryId` and adds 1 to `nextQueryId`.
3. It stores a withdraw in flight under that query id: the player, the amount and the block time.
4. It sends `AskToTransfer` to the table wallet with the bounce mode `BounceMode.Only256BitsOfBody`. The message carries the rest of the TON of the Withdraw.

| `AskToTransfer` field | Value |
|---|---|
| `queryId` | the query id of step 2 |
| `jettonAmount` | the amount of the Withdraw |
| `transferRecipient` | the player |
| `sendExcessesTo` | the player |
| `customPayload` | null |
| `forwardTonAmount` | 0 |
| `forwardPayload` | empty |

The table wallet also rejects a recipient outside the basechain. So the table rejects a Withdraw from such a sender with `WrongWorkchain`.

### Withdraw TON

Serves intent 2, `gameplay/money.md` intent 2 and principles 2 and 6.

A jetton transfer of a Withdraw has two steps:

1. **Table wallet step:** the table wallet handles `AskToTransfer` and sends the jettons to the jetton wallet of the player.
2. **Receiver wallet step:** the jetton wallet of the player receives the jettons and adds them to its balance.

The minimum TON of a Withdraw covers these parts. GameTable computes it at run time from the constants in `fees.tolk` and the fee prices of the chain (`contracts/table.md`, *Gas and fees*):

- The gas of the Withdraw handler of the table.
- The forward fee of `AskToTransfer` to the table wallet.
- The gas of the table wallet step.
- The forward fee of the transfer to the jetton wallet of the player.
- The gas of the receiver wallet step.

So the receiver wallet step almost never fails for too little TON. This minimum is also more than the check `checkAmountIsEnoughToTransfer` of the table wallet requires. So the table wallet does not reject the transfer for too little TON.

GameTable rejects a Withdraw with less TON than this minimum with `NotEnoughTon`. The rejected Withdraw changes nothing (principle 6). GameTable runs this check before step 1 of *Withdraw transfer*, so no balance and no total changes.

A gas test measures the gas of each part with the jetton wallet of `contracts/jetton/`. Each gas constant in `fees.tolk` is not less than the measured gas of its part.

### Failed withdraw

Serves intent 2 and principle 2.

When the table wallet rejects `AskToTransfer`, the message bounces to the table. The first 256 bits of the bounced body hold the opcode, `queryId` and `jettonAmount`.

`onBouncedMessage` does these steps:

1. It ignores a bounce from a sender that is not the table wallet.
2. It ignores a bounce whose opcode is not `AskToTransfer`.
3. It reads the withdraw in flight for `queryId`. When none exists, it changes nothing.
4. Else it adds the amount back to the balance of the player and removes it from `withdrawnTotal`. It removes the withdraw in flight. It sends the events `WithdrawReturned` and `BalanceChanged`.

`onBouncedMessage` sends no excess. The TON that a bounce brings stays in the table balance, and it pays the storage fee of the table (`contracts/table.md`, *Storage fee*).

The tests deliver each bounce of this section from a chosen sender: from the table wallet, and from a different jetton wallet for the check of step 1.

The table removes a withdraw in flight when it is older than the bounce window. Each Withdraw removes up to 4 such records, the oldest first. The query ids increase, so the oldest record has the smallest key. The design assumes that each bounce arrives within the bounce window (see *Open questions*).

### Failed receiver wallet step

Serves principles 2 and 7.

The table wallet can accept `AskToTransfer`, and then the receiver wallet step can fail. Then the table wallet adds the jettons back to its own balance and sends nothing to the table. The table never learns of the failure. These jettons become stray, and the player loses them. The minimum TON of *Withdraw TON* makes this failure rare, but it does not remove it.

The README has a heading `## Known risks`. The text under that heading states this risk and the fix for a production version (principle 7). The fix: a table wallet that sends a message to the table when the receiver wallet step bounces. With that message, the table adds the amount back to the balance of the player, as for a failed table wallet step.

### Stray jettons

Serves principle 2.

Stray jettons stay in the table wallet. The table never adds them to a balance or to the pot. No message moves them. A sum of all balances and the pot can be lower than the jetton balance of the table wallet, but never higher.

## Acceptance criteria

- [ ] A CI test checks each file in `contracts/jetton/` against `contracts/jetton.sha256`. A fixture with one changed byte fails the test. (intents 1 and 2)
- [ ] After a deploy through the lobby, `get_table_wallet()` returns the address that `get_wallet_address` of the jetton master gives for the table address. (intent 1)
- [ ] A `ResponseWalletAddress` from a sender that is not the jetton master fails and changes nothing. A second `ResponseWalletAddress` from the jetton master fails and changes nothing. (intent 1)
- [ ] After a deploy through the lobby, the table sends one `TableReady` in the transaction that stores the table wallet. The lobby sends one `TableOpened` event for the table. (intent 1)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the words `wallet discovery` and `production`. A test checks this with a text search, with no human step (principles 7 and 8).
- [ ] A gas test measures the gas of the init step, the master step, the reply step and the ready step. The minimum TON of an `InitTable` is not less than their sum and the forward fees of *InitTable TON*. (intent 1)
- [ ] An `InitTable` from the lobby of the origin with 1 nanoton less than its minimum TON fails with `NotEnoughTon` and changes nothing. An `InitTable` with exactly its minimum TON completes the init step, the master step and the reply step: the table stores its table wallet and sends `TableReady` with TON that covers the ready step. (intent 1)
- [ ] A `TransferNotificationForRecipient` from an address that is not the table wallet adds nothing to a balance or to `acceptedTotal`. This includes a notification from a wallet of the same jetton that a different owner holds. (intent 1)
- [ ] A deposit of amount X with a forward TON amount above 0 adds X to the balance of the sender and to `acceptedTotal`. (intent 1)
- [ ] A transfer to the table with a forward TON amount of 0 changes no balance and no total. The jetton balance of the table wallet increases. (intent 1)
- [ ] A mint to the table address changes no balance and no total. The table sends `StrayJettons`. (intent 1)
- [ ] A Withdraw sends `AskToTransfer` to the table wallet with the fields of *Withdraw transfer*. The jetton wallet of the player receives the amount. (intent 2)
- [ ] A Withdraw with 1 nanoton less than its minimum TON fails with `NotEnoughTon`. The balance of the player, `withdrawnTotal` and the withdraws in flight stay unchanged, and the table sends no `AskToTransfer`. (intent 2)
- [ ] A Withdraw with exactly its minimum TON completes both steps: the jetton wallet of the player receives the amount. (intent 2)
- [ ] A gas test measures the gas of the Withdraw handler, the table wallet step and the receiver wallet step. The minimum TON of a Withdraw is not less than their sum and the two forward fees. (intent 2)
- [ ] The README has a heading `## Known risks`. The text under that heading holds the word `withdraw` and the word `production`. A test checks this with a text search, with no human step (principles 7 and 8).
- [ ] A test delivers a bounced `AskToTransfer` from the table wallet with the query id of a withdraw in flight. The amount returns to the balance of the player, and `withdrawnTotal` decreases by the amount. (intent 2)
- [ ] A bounced `AskToTransfer` from a sender that is not the table wallet changes nothing. A bounce with an unknown query id changes nothing. (intent 2)
- [ ] After each step of a money test, the sum of all balances and the pot equals `acceptedTotal` less `withdrawnTotal`. A withdraw in flight counts as withdrawn. (intents 1 and 2)

## Open questions

- What is the bounce window, and can a bounce of `AskToTransfer` arrive after it? Tolk has `BounceMode.RichBounce`, which returns the whole body with the player address. When the network supports it, the table needs no withdraw in flight. Does TON testnet support it?
- Which minimum forward TON amount must a deposit carry, so that the notification handler never runs out of gas? Where does the console or the README state it?
- Must a deposit that arrives before the table knows its table wallet stay stray? The table cannot check its sender.
