import "@stdlib/reflection"
import "@acton/fmt"
// The deploy factory and the shared helpers of the contract tests.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/tlb/maybe"
import "@acton/types/big_array"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/getters"
import "@contracts/shoe"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@jetton/contracts/storage"
import "money-setup"

const TEST_SEED = 20261218
const TEST_BLIND = 100

struct TableOptions {
    deckCount: int = 1
    minPlayers: int = 2
    maxSeats: int = 10
    blind: int = TEST_BLIND
    turnTime: int = 60
    tableIndex: int = 0
    fundedPlayers: int = 10 // players p1..pN get `balance`
    balance: int = 10 * TEST_BLIND
    richPlayer: int = 0     // player p`richPlayer` gets `richBalance` in place of `balance`
    richBalance: int = 0
}

fun player(i: int): Treasury {
    return testing.treasury(format("p{}", i));
}

fun maintainer(): Treasury {
    return testing.treasury("maintainer");
}

fun testLobby(): Treasury {
    return testing.treasury("lobby");
}

fun jettonAdmin(): Treasury {
    return testing.treasury("jetton admin");
}

// The jetton master of the tables, not deployed yet. Its address depends only on its deploy data.
fun jettonMinter(): JettonMinter {
    return JettonMinter.fromStorage({
        totalSupply: 0,
        adminAddress: jettonAdmin().address,
        nextAdminAddress: null,
        metadata: createEmptyCell(),
    });
}

// Deploys the jetton master of the tables. A second deploy in the same test only adds TON.
fun deployJetton(): JettonMinter {
    val minter = jettonMinter();
    val deploy = createMessage({
        bounce: false,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: minter.stateInit! },
        body: TopUpGrams {},
    });
    expect(net.send(jettonAdmin().address, deploy)).toHaveSuccessfulTx({ to: minter.address });
    return minter;
}

// The lobby of the origin of the test tables, and the table index of the options.
fun TableOptions.origin(self): TableOrigin {
    return { lobby: testLobby().address, tableIndex: self.tableIndex };
}

// The config that the test lobby sends in the InitTable of the options.
fun TableOptions.config(self): TableConfig {
    return {
        version: {
            major: 0,
            minor: 1,
            patch: 0,
        },
        jettonMaster: jettonMinter().address,
        maintainer: maintainer().address,
        blind: self.blind,
        turnTime: self.turnTime,
        deckCount: self.deckCount,
        minPlayers: self.minPlayers,
        maxSeats: self.maxSeats,
    };
}

// The InitTable body with `config`. The wallet reply returns its excess to `sendExcessesTo`.
fun initTableBody(config: TableConfig, sendExcessesTo: address): cell {
    return InitTable {
        config: config.toCell(),
        sendExcessesTo: sendExcessesTo,
    }.toCell();
}

// `from` sends an InitTable with `config` and `value` TON to `table`. `table` is a TestGameTable
// or a GameTable.
fun sendInitTable<T>(table: T, from: address, config: TableConfig, value: int): SendResultList {
    return table.sendAny(from, initTableBody(config, from), { value: value, bounce: true });
}

// The deploy message of the lobby: the deploy data, with InitTable as the body
// (contracts/jetton.md, Wallet discovery). The test lobby sends it and gets the excess. The
// InitTable must be accepted.
fun sendDeployWithInit(stateInit: ContractState, config: TableConfig): SendResultList {
    val deploy = createMessage({
        bounce: false,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: stateInit },
        body: initTableBody(config, testLobby().address),
    });
    val result = net.send(testLobby().address, deploy);
    expect(result).toHaveSuccessfulTx<InitTable>({ from: testLobby().address });
    return result;
}

// The deploy data of a table: the initial state of contracts/table.md, Storage layout, with the
// origin of the options. The config comes in InitTable, and the balances come from deposits.
fun TableOptions.deployState(self): TableState {
    return TableState.initial(self.origin());
}

// The TestGameTable with `state` as its deploy data and an empty queue, not deployed yet.
fun testTableOfState(state: TableState): TestGameTable {
    testing.setRandomSeed(TEST_SEED);
    val root = TableStorage.fromState(state);
    return TestGameTable.fromStorage({
        origin: root.origin,
        config: root.config,
        ledger: root.ledger,
        game: root.game,
        nextCards: createEmptyCell(),
    });
}

// The table of the options, not deployed yet. A start-check test sends the deploy itself.
fun newTestTable(opts: TableOptions): TestGameTable {
    return testTableOfState(opts.deployState());
}

fun newGameTable(opts: TableOptions, seed: int): GameTable {
    testing.setRandomSeed(seed);
    return GameTable.fromStorage(TableStorage.fromState(opts.deployState()));
}

// The jetton master of `table`, read from its config.
fun minterOf(table: TestGameTable): JettonMinter {
    return JettonMinter.fromAddress(table.getConfig()!.jettonMaster);
}

// Mints and deposits the balance of each funded player: p1..pN get `balance`, and player
// p`richPlayer` gets `richBalance`. The table must know its table wallet.
fun fundPlayers<T>(table: T, minter: JettonMinter, opts: TableOptions) {
    var i = 1;
    while (i <= opts.fundedPlayers) {
        val amount = i == opts.richPlayer ? opts.richBalance : opts.balance;
        mintTo(minter, player(i).address, amount);
        expect(deposit(table, minter, player(i), amount)).toHaveSuccessfulTx({ to: table.address });
        i += 1;
    }
}

// Deploys the jetton master, then the table with InitTable. So the table knows its table wallet.
// Then each funded player gets jettons and deposits them.
fun deployTestTable(opts: TableOptions): TestGameTable {
    val minter = deployJetton();
    val table = newTestTable(opts);
    sendDeployWithInit(table.stateInit!, opts.config());
    fundPlayers(table, minter, opts);
    return table;
}

fun deployGameTable(opts: TableOptions, seed: int): GameTable {
    val minter = deployJetton();
    val table = newGameTable(opts, seed);
    sendDeployWithInit(table.stateInit!, opts.config());
    fundPlayers(table, minter, opts);
    return table;
}

// Deploys the jetton master, then a table with an empty deploy body. So the table holds the
// initial state: no config and no table wallet.
fun deployTableWithNoConfig(): TestGameTable {
    deployJetton();
    val table = newTestTable({});
    expect(
        table.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: table.address });
    return table;
}

// A table with the config of the default options and no table wallet: the InitTable of the test
// lobby waits for the reply of the jetton master. So ResponseWalletAddress passes its checks.
fun deployTableWithNoWallet(): TestGameTable {
    val table = deployTableWithNoConfig();
    sendInitTableUndelivered(table, testLobby().address, testLobby().address);
    return table;
}

// `from` sends an InitTable with the default config and `sendExcessesTo` to `table` in one
// transaction. The RequestWalletAddress to the jetton master stays undelivered, so no reply comes.
fun sendInitTableUndelivered(table: TestGameTable, from: address, sendExcessesTo: address) {
    val init = createMessage({
        bounce: true,
        value: grams("1"),
        dest: table.address,
        body: initTableBody(TableOptions {}.config(), sendExcessesTo),
    });
    val sent: SendResultList = BigArray<SendResult>.createFromArray(
        [testing.processSingleTraceStep(from, init)],
    );
    expect(sent).toHaveSuccessfulTx<InitTable>({ to: table.address });
}

// The reply of the jetton master to the wallet request of a table.
fun walletReplyBody(wallet: address?): cell {
    return ResponseWalletAddress {
        queryId: 0,
        jettonWalletAddress: wallet,
        ownerAddress: null,
    }.toCell();
}

// The body of the event T that `from` sent, inline or in a reference. Fails when no such event exists.
fun expectEvent<T>(result: SendResultList, from: address): T {
    val found = result.findExternalOutMessage<T>({ from: from });
    expect(found).toBeNotNull();
    return found!.loadBody();
}

// The values of all getters. A rejection test compares the values before and after the message.
struct TableSnapshot {
    upkeep: UpkeepState
    version: (int, int, int)
    origin: TableOrigin
    config: TableConfig?
    tableWallet: address?
    ledger: LedgerView
    balances: map<address, coins>
    seats: map<uint32, Seat>
    round: RoundView
    shoe: ShoeView
    withdrawsInFlight: map<uint64, InFlightWithdraw>
}

fun TestGameTable.snapshot(self): TableSnapshot {
    return {
        upkeep: self.getUpkeepState(),
        version: self.getVersion(),
        origin: self.getOrigin(),
        config: self.getConfig(),
        tableWallet: self.getTableWallet(),
        ledger: self.getLedger(),
        balances: self.getBalances(),
        seats: self.getSeats(),
        round: self.getRound(),
        shoe: self.getShoe(),
        withdrawsInFlight: self.getWithdrawsInFlight(),
    };
}

// The storage fee that the transaction of `account` in `result` paid. 0 when it paid none.
fun storageFeeOf(result: SendResultList, account: address): coins {
    val tx = result.findTransaction({ to: account });
    expect(tx).toBeNotNull();
    val description = tx!.description.load();
    if (description is TlbTransOrd) {
        val storage = description.storagePh;
        if (storage is TlbJust<TlbTrStoragePhase>) {
            return storage.value.storageFeesCollected;
        }
    }
    return 0;
}

// table#3, the minimum TON. Each handler test calls this helper with the body of its message.
// The message with 1 nanoton less than `minimum` fails with 1100 and changes nothing. Then the
// same message with exactly `minimum` succeeds, so the check is active and not a constant failure.
fun expectTonFloor(table: TestGameTable, from: address, body: cell, minimum: int) {
    val before = table.snapshot();
    val low = table.sendAny(from, body, { value: minimum - 1, bounce: true });
    expect(low).toHaveFailedTx({ to: table.address, exitCode: 1100 });
    expect(table.snapshot()).toEqual(before);
    val exact = table.sendAny(from, body, { value: minimum, bounce: true });
    expect(exact).toHaveSuccessfulTx({ to: table.address });
}

// table#3, the excess return. The accepted message returns its excess to `from` with
// ReturnExcessesBack. The table balance is not less than before, less the storage fee.
fun expectExcessReturned(table: TestGameTable, from: address, body: cell, minimum: int) {
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(from, body, { value: minimum + grams("1"), bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(result).toHaveSuccessfulTx<ReturnExcessesBack>({ from: table.address, to: from });
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

fun GameTable.snapshot(self): TableSnapshot {
    return {
        upkeep: self.getUpkeepState(),
        version: self.getVersion(),
        origin: self.getOrigin(),
        config: self.getConfig(),
        tableWallet: self.getTableWallet(),
        ledger: self.getLedger(),
        balances: self.getBalances(),
        seats: self.getSeats(),
        round: self.getRound(),
        shoe: self.getShoe(),
        withdrawsInFlight: self.getWithdrawsInFlight(),
    };
}

// The NextCards cell of a list of card values, first card first.
fun nextCardsOf(values: array<int>): cell {
    var bits = beginCell();
    var index = 0;
    while (index < values.size()) {
        bits.storeUint(values.get(index), 6);
        index += 1;
    }
    while (index < MAX_NEXT_CARDS) {
        bits.storeUint(0, 6);
        index += 1;
    }
    return NextCards {
        count: values.size(),
        values: bits.endCell().beginParse() as bits192,
    }.toCell() as cell;
}

// The SetNextCards body with the queue `values`, first card first.
fun setNextCardsBody(values: array<int>): cell {
    return SetNextCards { cards: nextCardsOf(values) as Cell<NextCards> }.toCell();
}

// Sets the next-card queue of `table` to `values`, in the order of the draws.
fun queueCards(table: TestGameTable, values: array<int>) {
    val body = setNextCardsBody(values);
    expect(
        table.sendAny(maintainer().address, body, { value: grams("1"), bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
}

// The event ids of the events that `from` sent, in the order of the transactions and of the
// sends in each transaction.
fun eventIdsOf(result: SendResultList, from: address): array<int> {
    var ids: array<int> = [];
    var txIndex = 0;
    while (txIndex < result.size()) {
        val externals = result.at(txIndex).externals;
        var index = 0;
        while (index < externals.size()) {
            val event = (externals.get(index) as Cell<
                TlbMessage<RemainingBitsAndRefs, TlbExternalOutMessageInfo>,
            >).load();
            if (event.info.src == from) {
                ids.push(event.loadBody().preloadUint(32));
            }
            index += 1;
        }
        txIndex += 1;
    }
    return ids;
}

// The number of internal messages that `from` sent to `to` in `result`. With `opcode`, only the
// messages whose body starts with that opcode count.
fun internalMessageCount(result: SendResultList, from: address, to: address, opcode: int?): int {
    var count = 0;
    var txIndex = 0;
    while (txIndex < result.size()) {
        val out = result.at(txIndex).outMessages;
        var index = 0;
        while (index < out.size()) {
            val message = out.atCell(index);
            if (message.beginParse().preloadUint(1) == 0) {
                val sent = (message as Cell<TlbMessageRelaxedGeneric>).load();
                val sentOpcode = sent.loadOpcode();
                if (
                    sent.info.src == from && sent.info.dest == to &&
                    (opcode == null || (sentOpcode != null && sentOpcode == opcode))
                ) {
                    count += 1;
                }
            }
            index += 1;
        }
        txIndex += 1;
    }
    return count;
}

// The number of ReturnExcessesBack messages that `from` sent to `to` in `result`.
fun excessReturnCount(result: SendResultList, from: address, to: address): int {
    return internalMessageCount(
        result,
        from,
        to,
        reflect.serializationPrefixOf<ReturnExcessesBack>().0,
    );
}

// The bodies of all events T that `from` sent, in the order of `eventIdsOf`.
fun eventsOf<T>(result: SendResultList, from: address): array<T> {
    val prefix = reflect.serializationPrefixOf<T>().0;
    var events: array<T> = [];
    var txIndex = 0;
    while (txIndex < result.size()) {
        val externals = result.at(txIndex).externals;
        var index = 0;
        while (index < externals.size()) {
            val event = (externals.get(index) as Cell<
                TlbMessage<RemainingBitsAndRefs, TlbExternalOutMessageInfo>,
            >).load();
            val body = event.loadBody();
            if (event.info.src == from && body.preloadUint(32) == prefix) {
                events.push(T.fromSlice(body));
            }
            index += 1;
        }
        txIndex += 1;
    }
    return events;
}

// The gate cards of each RoundStarted event that `from` sent in `result`, in the order of the draws.
fun gatesOf(result: SendResultList, from: address): array<int> {
    val started = eventsOf<RoundStarted>(result, from);
    var gates: array<int> = [];
    var index = 0;
    while (index < started.size()) {
        gates.push(started.get(index).gate1);
        gates.push(started.get(index).gate2);
        index += 1;
    }
    return gates;
}

fun appendAll(mutate to: array<int>, values: array<int>) {
    var index = 0;
    while (index < values.size()) {
        to.push(values.get(index));
        index += 1;
    }
}
