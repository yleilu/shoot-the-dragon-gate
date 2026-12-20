// The ready step of the lobby (contracts/lobby.md, Table ready and Table list).
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/lobby-handlers"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

const V010: Version = {
    major: 0,
    minor: 1,
    patch: 0,
}

// The one TableOpened event of `lobby` in `result`.
fun tableOpenedOf(result: SendResultList, lobby: GameLobby): TableOpened {
    val events = tableOpenedEvents(result, lobby.address);
    expect(events.size()).toEqual(1);
    return events.get(0);
}

// `table` gets the reply of the jetton master with its table wallet.
fun deliverWalletReply(table: GameTable): SendResultList {
    val body = walletReplyBody(walletOf(table.address));
    return table.sendAny(jettonMinter().address, body, { value: grams("1"), bounce: false });
}

get fun `test lobby#1 an open with exactly the open minimum ends with TableOpened and a ReturnExcessesBack with the queryId of the open`() {
    val lobby = deployLobby(V010);
    val result = openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val table = openedTable(lobby, 0);
    expect(table.getTableWallet()! == jettonMinter().getWalletAddress(table.address)).toBeTrue();
    val event = tableOpenedOf(result, lobby);
    expect(event.queryId).toEqual(OPEN_QUERY_ID);
    expect(event.opener! == opener().address).toBeTrue();
    expect(event.tableIndex).toEqual(0);
    expect(event.table == table.address).toBeTrue();
    expect(excessReturnCount(result, lobby.address, opener().address)).toEqual(1);
    val excess = result.findTransaction<ReturnExcessesBack>({
        from: lobby.address,
        to: opener().address,
    })!;
    expect(excess.loadBody<ReturnExcessesBack>().queryId).toEqual(OPEN_QUERY_ID);
}

get fun `test lobby#1 after TableReady the lobby removes the pending open from both maps and keeps its TON balance`() {
    val lobby = deployLobby(V010);
    val open = createMessage({
        bounce: true,
        value: grams("1"),
        dest: lobby.address,
        body: openBody(validParams()),
    });
    val cursor = testing.createTraceIterationCursor(opener().address, open);
    cursor.executeTill<RequestWalletAddress>({ to: jettonMinter().address });
    // Positive: the pending open waits in both maps before the ready step.
    expect(lobby.getPendingOpens().isEmpty()).toBeFalse();
    expect(openOrderOf(lobby).isEmpty()).toBeFalse();
    val balanceBefore = testing.getAccountBalance(lobby.address);
    val rest = cursor.executeAllRemaining();
    expect(rest).toHaveSuccessfulTx<TableReady>({ to: lobby.address });
    expect(lobby.getPendingOpens().isEmpty()).toBeTrue();
    expect(openOrderOf(lobby).isEmpty()).toBeTrue();
    val balanceAfter = testing.getAccountBalance(lobby.address);
    expect(balanceAfter + storageFeeOf(rest, lobby.address) >= balanceBefore).toBeTrue();
}

// `from` sends a TableReady with `tableIndex`. The lobby rejects it with 1801 and changes nothing.
fun expectReadyRejected(lobby: GameLobby, from: address, tableIndex: int) {
    val before = lobby.snapshot();
    val result = lobby.sendAny(
        from,
        tableReadyBody(tableIndex),
        { value: grams("1"), bounce: true },
    );
    expect(result).toHaveFailedTx({ to: lobby.address, exitCode: 1801 });
    expect(tableOpenedEvents(result, lobby.address)).toBeEmpty();
    expect(excessReturnCount(result, lobby.address, opener().address)).toEqual(0);
    expect(lobby.snapshot()).toEqual(before);
}

get fun `test architecture#4 a TableReady from an address that is not the table address of its index fails with 1801 and changes nothing`() {
    val lobby = deployLobby(V010);
    openUntilDeploy(lobby, opener(), validParams(), grams("1"));
    val table = openedTable(lobby, 0);
    expectReadyRejected(lobby, player(1).address, 0);
    expectReadyRejected(lobby, table.address, 1);
    // Positive: the table address of index 0 passes the check.
    val ready = lobby.sendAny(
        table.address,
        tableReadyBody(0),
        { value: grams("1"), bounce: true },
    );
    expect(ready).toHaveSuccessfulTx({ to: lobby.address });
    expect(tableOpenedOf(ready, lobby).opener! == opener().address).toBeTrue();
}

// A TestGameTable that names this lobby as its origin runs InitTable and sends a real
// TableReady(0), but its address is not the GameTable address of index 0.
get fun `test architecture#4 a TableReady from a test table with the origin of the lobby fails with 1801 and changes nothing`() {
    val lobby = deployLobby(V010);
    deployJetton();
    val impostor = newTestTable({ lobby: lobby.address, tableIndex: 0 });
    expect(impostor.address == lobby.getTableAddress(0)).toBeFalse();
    val before = lobby.snapshot();
    val deploy = createMessage({
        bounce: false,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: impostor.stateInit! },
        body: initTableBody(TableOptions {}.config()),
    });
    val result = net.send(lobby.address, deploy);
    expect(result).toHaveSuccessfulTx<InitTable>({ to: impostor.address });
    expect(result).toHaveFailedTx<TableReady>({
        from: impostor.address,
        to: lobby.address,
        exitCode: 1801,
    });
    expect(tableOpenedEvents(result, lobby.address)).toBeEmpty();
    expect(excessReturnCount(result, lobby.address, opener().address)).toEqual(0);
    expect(lobby.snapshot()).toEqual(before);
    // Positive: the GameTable of index 0 sends the same TableReady and the check passes.
    val ok = openTable(lobby, opener(), validParams(), grams("1"));
    expect(tableOpenedOf(ok, lobby).table == lobby.getTableAddress(0)).toBeTrue();
}

get fun `test architecture#4 a TableReady after the pending open expired sends TableOpened with no opener and a queryId of 0`() {
    val lobby = deployLobby(V010);
    val start = testing.getNow();
    openUntilDeploy(lobby, opener(), validParams(), grams("1"));
    val table = openedTable(lobby, 0);
    testing.setNow(start + OPEN_BOUNCE_WINDOW + 1);
    // The second open removes the expired pending open. Its own TableOpened names its opener.
    val second = openTable(lobby, opener(), validParams(), grams("1"));
    expect(tableOpenedOf(second, lobby).opener! == opener().address).toBeTrue();
    expect(lobby.getPendingOpens().isEmpty()).toBeTrue();
    val balanceBefore = testing.getAccountBalance(lobby.address);
    val reply = deliverWalletReply(table);
    expect(reply).toHaveSuccessfulTx<TableReady>({ from: table.address, to: lobby.address });
    val event = tableOpenedOf(reply, lobby);
    expect(event.opener == null).toBeTrue();
    expect(event.queryId).toEqual(0);
    expect(event.tableIndex).toEqual(0);
    expect(event.table == table.address).toBeTrue();
    expect(excessReturnCount(reply, lobby.address, opener().address)).toEqual(0);
    expect(testing.getAccountBalance(lobby.address) > balanceBefore).toBeTrue();
}

get fun `test architecture#4 a second TableReady from the same table finds no pending open and keeps the TON`() {
    val lobby = deployLobby(V010);
    val first = openTable(lobby, opener(), validParams(), grams("1"));
    // Positive: the first TableReady returned the excess to the opener.
    expect(excessReturnCount(first, lobby.address, opener().address)).toEqual(1);
    val table = openedTable(lobby, 0);
    val before = lobby.snapshot();
    val balanceBefore = testing.getAccountBalance(lobby.address);
    val again = lobby.sendAny(
        table.address,
        tableReadyBody(0),
        { value: grams("1"), bounce: true },
    );
    expect(again).toHaveSuccessfulTx({ to: lobby.address });
    val event = tableOpenedOf(again, lobby);
    expect(event.opener == null).toBeTrue();
    expect(event.queryId).toEqual(0);
    expect(again.at(0).outMessages.size()).toEqual(1); // the event only
    expect(lobby.snapshot()).toEqual(before);
    expect(testing.getAccountBalance(lobby.address) > balanceBefore + grams("0.9")).toBeTrue();
}

get fun `test lobby#1 a front-run deploy of the next index with an empty body and with another InitTable does not change the open`() {
    val lobby = deployLobby(V010);
    val origin: TableOrigin = { lobby: lobby.address, tableIndex: 0 };
    val table = GameTable.fromStorage(TableStorage.fromState(TableState.initial(origin)));
    expect(table.address == lobby.getTableAddress(0)).toBeTrue();
    val empty = createMessage({
        bounce: false,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: table.stateInit! },
    });
    expect(net.send(player(1).address, empty)).toHaveSuccessfulTx({ to: table.address });
    val other = createMessage({
        bounce: true,
        value: grams("1"),
        dest: { workchain: BASECHAIN, stateInit: table.stateInit! },
        body: initTableBody(TableOptions { blind: 999 }.config()),
    });
    expect(
        net.send(player(1).address, other),
    ).toHaveFailedTx({ to: table.address, exitCode: 1008 });
    val result = openTable(lobby, opener(), validParams(), grams("1"));
    expect(table.getConfig()!.blind).toEqual(validParams().blind);
    val event = tableOpenedOf(result, lobby);
    expect(event.opener! == opener().address).toBeTrue();
    expect(event.table == table.address).toBeTrue();
}

// The table addresses of the open tables, from the getters only (contracts/lobby.md, Table list).
fun listedTables(lobby: GameLobby): array<address> {
    var listed: array<address> = [];
    var index = 0;
    while (index < lobby.getNextTableIndex()) {
        val table = lobby.getTableAddress(index);
        if (isDeployed(table) && GameTable.fromAddress(table).getTableWallet() != null) {
            listed.push(table);
        }
        index += 1;
    }
    return listed;
}

get fun `test architecture#4 after two opens and one bounced deploy the table list gives the two open tables, and a fold of TableOpened gives the same`() {
    val lobby = deployLobby(V010);
    val first = openTable(lobby, opener(), validParams(), grams("1"));
    openUndelivered(lobby, opener(), validParams(), grams("1"));
    val bounced = openedTable(lobby, 1).address;
    val bounce = deliverBounce(lobby, bounced, initTableBody(TableOptions {}.config()));
    expect(
        bounce.at(0).outMessages.at<TableDeployBounced>(0).info.dest == opener().address,
    ).toBeTrue();
    val third = openTable(lobby, opener(), validParams(), grams("1"));
    val listed = listedTables(lobby);
    expect(listed.size()).toEqual(2);
    expect(listed.get(0) == openedTable(lobby, 0).address).toBeTrue();
    expect(listed.get(1) == openedTable(lobby, 2).address).toBeTrue();
    var folded: array<address> = [];
    folded.push(tableOpenedOf(first, lobby).table);
    expect(tableOpenedEvents(bounce, lobby.address)).toBeEmpty();
    folded.push(tableOpenedOf(third, lobby).table);
    expect(folded.size()).toEqual(listed.size());
    expect(folded.get(0) == listed.get(0)).toBeTrue();
    expect(folded.get(1) == listed.get(1)).toBeTrue();
}
