// table#1 for the init of a table (contracts/table.md, Init, Start check and Getters).
import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/init-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

// The number of RequestWalletAddress messages that `table` sent to the jetton master in `result`.
fun walletRequestCount(result: SendResultList, table: address): int {
    return internalMessageCount(
        result,
        table,
        jettonMinter().address,
        reflect.serializationPrefixOf<RequestWalletAddress>().0,
    );
}

get fun `test table#1 an InitTable from a sender that is not the lobby of the origin fails with 1008 and sends no RequestWalletAddress`() {
    val table = deployTableWithNoConfig();
    val before = table.snapshot();
    val result = sendInitTable(table, player(1).address, TableOptions {}.config(), grams("1"));
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1008 });
    expect(table.getConfig() == null).toBeTrue();
    expect(walletRequestCount(result, table.address)).toEqual(0);
    expect(table.snapshot()).toEqual(before);
    // A deploy message with the state init of a table and an InitTable from a different sender.
    val other = newTestTable({ tableIndex: 1 });
    val deploy = createMessage({
        bounce: true,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: other.stateInit! },
        body: initTableBody(TableOptions { tableIndex: 1 }.config(), player(1).address),
    });
    val deployResult = net.send(player(1).address, deploy);
    expect(deployResult).toHaveFailedTx({ to: other.address, exitCode: 1008 });
    expect(walletRequestCount(deployResult, other.address)).toEqual(0);
    // Positive: the same InitTable from the lobby of the origin is accepted.
    val accepted = sendInitTable(table, testLobby().address, TableOptions {}.config(), grams("1"));
    expect(accepted).toHaveSuccessfulTx<InitTable>({ to: table.address });
    expect(walletRequestCount(accepted, table.address)).toEqual(1);
    expect(table.getConfig()!).toEqual(TableOptions {}.config());
}

get fun `test table#1 a second InitTable from the lobby of the origin fails with 1009 and keeps the first config`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val result = sendInitTable(
        table,
        testLobby().address,
        TableOptions { blind: 200 }.config(),
        grams("1"),
    );
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1009 });
    expect(walletRequestCount(result, table.address)).toEqual(0);
    expect(table.getConfig()!.blind).toEqual(100);
    expect(table.snapshot()).toEqual(before);
}

get fun `test table#1 before init a Join, a Withdraw and a ResponseWalletAddress fail with 1007, and an empty body adds its TON`() {
    val table = deployTableWithNoConfig();
    val before = table.snapshot();
    val join = table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    expect(join).toHaveFailedTx({ to: table.address, exitCode: 1007 });
    expect(table.snapshot()).toEqual(before);
    val withdraw = sendWithdraw(table, player(1).address, 0);
    expect(withdraw).toHaveFailedTx({ to: table.address, exitCode: 1007 });
    expect(table.snapshot()).toEqual(before);
    val reply = walletReplyBody(walletOf(table.address));
    val early = table.sendAny(jettonMinter().address, reply, { value: grams("1"), bounce: true });
    expect(early).toHaveFailedTx({ to: table.address, exitCode: 1007 });
    expect(table.snapshot()).toEqual(before);
    val balanceBefore = testing.getAccountBalance(table.address);
    val topUp = createMessage({ bounce: true, value: grams("1"), dest: table.address });
    expect(net.send(player(1).address, topUp)).toHaveSuccessfulTx({ to: table.address });
    expect(testing.getAccountBalance(table.address) > balanceBefore).toBeTrue();
    expect(table.snapshot()).toEqual(before);
    // Positive: after an accepted InitTable, the same reply passes the check and sets the wallet.
    sendInitTableUndelivered(table, testLobby().address, testLobby().address);
    val late = table.sendAny(jettonMinter().address, reply, { value: grams("1"), bounce: true });
    expect(late).toHaveSuccessfulTx({ to: table.address });
    expect(table.getTableWallet()! == walletOf(table.address)).toBeTrue();
}

// The getters of the initial state of contracts/table.md, Getters.
fun expectInitialState(table: TestGameTable, origin: TableOrigin) {
    expect(table.getConfig() == null).toBeTrue();
    expect(table.getVersion()).toEqual((0, 0, 0));
    expect(table.getShoe().fullSize).toEqual(0);
    expect(table.getShoe().cardsLeft).toEqual(0);
    expect(table.getOrigin()).toEqual(origin);
    expect(table.getTableWallet() == null).toBeTrue();
    expect(table.getLedger().acceptedTotal).toEqual(0);
    expect(table.getBalances()).toBeEmpty();
    expect(table.getSeats()).toBeEmpty();
    expect(table.getRound().roundId).toEqual(0);
    expect(table.getWithdrawsInFlight()).toBeEmpty();
}

get fun `test table#1 a deploy with an empty body from a sender that is not the lobby gives the initial state, and then the lobby can init`() {
    deployJetton();
    val opts: TableOptions = { tableIndex: 5 };
    val table = newTestTable(opts);
    expect(table.deploy(player(1).address, { value: grams("1") })).toHaveSuccessfulTx({
        to: table.address,
    });
    expectInitialState(table, opts.origin());
    val result = sendInitTable(table, testLobby().address, opts.config(), grams("1"));
    expect(result).toHaveSuccessfulTx<InitTable>({ to: table.address });
    expect(table.getConfig()!).toEqual(opts.config());
    expect(table.getVersion()).toEqual((0, 1, 0));
    expect(table.getShoe().fullSize).toEqual(52);
    expect(table.getShoe().cardsLeft).toEqual(52);
    expect(table.getOrigin()).toEqual(opts.origin());
}

get fun `test table#1 two tables with the same origin and different configs have the same address, and different indexes give different addresses`() {
    val table = deployTestTable({ blind: 100 });
    val other: TableOptions = { blind: 200, deckCount: 3 };
    expect(newTestTable(other).address == table.address).toBeTrue();
    expect(
        newGameTable({ blind: 100 }, TEST_SEED).address == newGameTable(other, TEST_SEED).address,
    ).toBeTrue();
    expect(newTestTable({ tableIndex: 1 }).address == table.address).toBeFalse();
    val game0 = newGameTable({}, TEST_SEED).address;
    expect(newGameTable({ tableIndex: 1 }, TEST_SEED).address == game0).toBeFalse();
}

get fun `test table#1 a direct deploy whose deploy data holds a config fails with 1004`() {
    var state = TableOptions {}.deployState();
    state.config = TableOptions {}.config();
    expectStateRejected(state);
    // Positive: the same deploy data with no config starts.
    expectDeployStarts({});
}

get fun `test table#1 round#4 an InitTable with a blind of 0 fails with 1005, and with a turn time of 3601 fails with 1006`() {
    expectInitFails({ blind: 0 }, 1005);
    expectInitFails({ turnTime: 3601 }, 1006);
    // Positive: a blind of 1 and a turn time of 3600 pass the checks.
    expectInitStarts({ blind: 1, tableIndex: 1 });
    expectInitStarts({ turnTime: 3600, tableIndex: 2 });
}

get fun `test table#1 a SetNextCards and a bounce run the address check first and fail with 1004 on a deploy data with a config`() {
    var state = TableOptions {}.deployState();
    state.config = TableOptions {}.config();
    val table = testTableOfState(state);
    expectDeployRejected(
        table.deploy(maintainer().address, { value: grams("1") }),
        table.address,
        1004,
    );
    val cards = table.sendAny(
        player(1).address,
        setNextCardsBody([]),
        { value: grams("1"), bounce: true },
    );
    expect(cards).toHaveFailedTx({ to: table.address, exitCode: 1004 });
    val bounce = bouncedBodyOf(beginCell().storeUint(0, 32).endCell());
    expect(deliverBounce(table, player(1).address, bounce)).toHaveFailedTx({
        to: table.address,
        exitCode: 1004,
    });
}

get fun `test table#1 before init a SetNextCards fails with 1007 and a bounce changes nothing`() {
    val table = deployTableWithNoConfig();
    val before = table.snapshot();
    val cards = table.sendAny(
        player(1).address,
        setNextCardsBody([]),
        { value: grams("1"), bounce: true },
    );
    expect(cards).toHaveFailedTx({ to: table.address, exitCode: 1007 });
    expect(table.snapshot()).toEqual(before);
    val bounce = bouncedBodyOf(beginCell().storeUint(0, 32).endCell());
    expect(deliverBounce(table, walletOf(table.address), bounce)).toHaveSuccessfulTx({
        to: table.address,
    });
    expect(table.snapshot()).toEqual(before);
    // Positive: after init, the same SetNextCards passes.
    val good = deployTestTable({ tableIndex: 1 });
    expect(
        good.sendAny(player(1).address, setNextCardsBody([]), { value: grams("1"), bounce: true }),
    ).toHaveSuccessfulTx({ to: good.address });
}
