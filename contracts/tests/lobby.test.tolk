import "@stdlib/reflection"
import "@acton/fmt"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/lobby-handlers"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/fee-setup"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/table-setup"

const V010: Version = {
    major: 0,
    minor: 1,
    patch: 0,
}

get fun `test lobby#1 an open message with valid parameters deploys one GameTable with those parameters`() {
    val lobby = deployLobby(V010);
    val params = validParams();
    val result = openTable(lobby, opener(), params, openMinimum());
    val table = openedTable(lobby, 0);
    expect(result).toHaveSuccessfulTx<InitTable>({ from: lobby.address, to: table.address });
    expect(isDeployed(table.address)).toBeTrue();
    val config = table.getConfig()!;
    expect(config.blind).toEqual(params.blind);
    expect(config.turnTime).toEqual(params.turnTime);
    expect(config.deckCount).toEqual(params.deckCount);
    expect(config.minPlayers).toEqual(params.minPlayers);
    expect(config.maxSeats).toEqual(params.maxSeats);
    val origin = table.getOrigin();
    expect(origin.lobby == lobby.address).toBeTrue();
    expect(origin.tableIndex).toEqual(0);
    expect(config.jettonMaster == jettonMinter().address).toBeTrue();
    expect(config.maintainer == maintainer().address).toBeTrue();
    expect(lobby.getNextTableIndex()).toEqual(1);
}

get fun `test lobby#1 two open messages with the same parameters deploy two tables with different addresses`() {
    val lobby = deployLobby(V010);
    val params = validParams();
    val first = openTable(lobby, opener(), params, openMinimum());
    val second = openTable(lobby, opener(), params, openMinimum());
    val table0 = openedTable(lobby, 0);
    val table1 = openedTable(lobby, 1);
    expect(table0.address == table1.address).toBeFalse();
    expect(first).toHaveSuccessfulTx({ from: lobby.address, to: table0.address });
    expect(second).toHaveSuccessfulTx({ from: lobby.address, to: table1.address });
    expect(table0.getOrigin().tableIndex).toEqual(0);
    expect(table1.getOrigin().tableIndex).toEqual(1);
    expect(lobby.getNextTableIndex()).toEqual(2);
}

get fun `test lobby#1 get_table_address of index 0, 1 and 2 gives the two opened tables and the next address`() {
    val lobby = deployLobby(V010);
    var other = validParams();
    other.blind = 2 * TEST_BLIND;
    val first = openTable(lobby, opener(), validParams(), openMinimum());
    val second = openTable(lobby, opener(), other, openMinimum());
    val table0 = openedTable(lobby, 0);
    val table1 = openedTable(lobby, 1);
    expect(first).toHaveSuccessfulTx<InitTable>({ from: lobby.address, to: table0.address });
    expect(second).toHaveSuccessfulTx<InitTable>({ from: lobby.address, to: table1.address });
    expect(table0.getConfig()!.blind).toEqual(TEST_BLIND);
    expect(table1.getConfig()!.blind).toEqual(2 * TEST_BLIND);
    // The address of index 2 is the hash of the origin of index 2 and the initial state.
    val origin: TableOrigin = { lobby: lobby.address, tableIndex: 2 };
    val next = GameTable.fromStorage(TableStorage.fromState(TableState.initial(origin)));
    expect(lobby.getTableAddress(2) == next.address).toBeTrue();
    expect(isDeployed(next.address)).toBeFalse();
    val third = openTable(lobby, opener(), validParams(), openMinimum());
    expect(third).toHaveSuccessfulTx<InitTable>({ from: lobby.address, to: next.address });
}

// The TableOpenRefused that the lobby sent to `to` in the first transaction of `result`.
fun refusalOf(result: SendResultList, lobby: GameLobby, to: address): TableOpenRefused {
    expect(result).toHaveSuccessfulTx<TableOpenRefused>({ from: lobby.address, to: to });
    return result.at(0).outMessages.at<TableOpenRefused>(0).loadBody();
}

// The open of `params` with `value` TON deploys no table, keeps the counter and the pending
// opens, and sends TableOpenRefused with `exitCode`. The lobby keeps no TON of the message.
fun expectOpenRefused(params: TableParams, value: int, bounce: bool, exitCode: int) {
    val lobby = deployLobby(V010);
    val before = lobby.snapshot();
    val balanceBefore = testing.getAccountBalance(lobby.address);
    val result = lobby.sendAny(
        opener().address,
        openBody(params),
        { value: value, bounce: bounce },
    );
    expect(result).toHaveSuccessfulTx({ to: lobby.address });
    val refusal = refusalOf(result, lobby, opener().address);
    expect(refusal.queryId).toEqual(OPEN_QUERY_ID);
    expect(refusal.exitCode).toEqual(exitCode);
    expect(isDeployed(openedTable(lobby, 0).address)).toBeFalse();
    expect(testing.getAccountBalance(lobby.address) <= balanceBefore).toBeTrue();
    expect(lobby.snapshot()).toEqual(before);
}

get fun `test lobby#1 an open message that fails a check does not change nextTableIndex`() {
    val lobby = deployLobby(V010);
    openTable(lobby, opener(), validParams(), openMinimum());
    expect(lobby.getNextTableIndex()).toEqual(1);
    var bad = validParams();
    bad.deckCount = 0;
    expect(
        openTable(lobby, opener(), bad, openMinimum()),
    ).toHaveSuccessfulTx<TableOpenRefused>({ from: lobby.address, to: opener().address });
    expect(lobby.getNextTableIndex()).toEqual(1);
    expect(
        openTable(lobby, opener(), validParams(), openMinimum() - 1),
    ).toHaveSuccessfulTx<TableOpenRefused>({ from: lobby.address, to: opener().address });
    expect(lobby.getNextTableIndex()).toEqual(1);
    // Positive: an open that passes all checks takes index 1.
    openTable(lobby, opener(), validParams(), openMinimum());
    expect(lobby.getNextTableIndex()).toEqual(2);
    expect(isDeployed(openedTable(lobby, 1).address)).toBeTrue();
}

get fun `test lobby#1 an open message with a deck count of 0 deploys no table and returns the funds with 1000`() {
    var params = validParams();
    params.deckCount = 0;
    expectOpenRefused(params, openMinimum(), true, 1000);
}

get fun `test lobby#1 an open message with a minimum of 1 player deploys no table and returns the funds with 1001`() {
    var params = validParams();
    params.minPlayers = 1;
    expectOpenRefused(params, openMinimum(), true, 1001);
}

get fun `test lobby#1 an open message with 11 seats deploys no table and returns the funds with 1002`() {
    var params = validParams();
    params.maxSeats = 11;
    expectOpenRefused(params, openMinimum(), true, 1002);
}

get fun `test lobby#1 an open message with more minimum players than seats deploys no table and returns the funds with 1003`() {
    var params = validParams();
    params.minPlayers = 5;
    params.maxSeats = 4;
    expectOpenRefused(params, openMinimum(), true, 1003);
}

get fun `test lobby#1 an open message with a blind of 0 deploys no table and returns the funds with 1005`() {
    var params = validParams();
    params.blind = 0;
    expectOpenRefused(params, openMinimum(), true, 1005);
}

get fun `test lobby#1 an open message with a turn time of 3601 deploys no table and returns the funds with 1006`() {
    var params = validParams();
    params.turnTime = 3601;
    expectOpenRefused(params, openMinimum(), true, 1006);
}

get fun `test lobby#1 an open message with too little TON deploys no table and returns the funds with 1800`() {
    expectOpenRefused(validParams(), openMinimum() - 1, true, 1800);
}

get fun `test lobby#1 a bad parameter wins over too little TON in the refusal code`() {
    var params = validParams();
    params.blind = 0;
    expectOpenRefused(params, openMinimum() - 1, true, 1005);
}

get fun `test lobby#1 a non-bounceable open message with a bad parameter also returns the funds`() {
    var params = validParams();
    params.deckCount = 0;
    expectOpenRefused(params, openMinimum(), false, 1000);
}

// No count bounds the pending opens of the open bounce window, so the gas tests use a lobby that
// holds this count of fresh pending opens. A map step costs more gas for a deeper map.
const WORST_PENDING_OPENS = 256

// A lobby with 4 expired pending opens, then `fresh` pending opens inside the open bounce window.
// The deploy of each open stays undelivered.
fun lobbyWithPendingOpens(fresh: int): GameLobby {
    val lobby = deployLobby(V010);
    val start = testing.getNow();
    repeat (4) {
        openUndelivered(lobby, opener(), validParams(), openMinimum());
    }
    testing.setNow(start + OPEN_BOUNCE_WINDOW / 2);
    var index = 0;
    while (index < fresh) {
        openUndelivered(lobby, opener(), validParams(), openMinimum());
        index += 1;
    }
    testing.setNow(start + OPEN_BOUNCE_WINDOW + 1);
    return lobby;
}

// The worst path of an open, with 256 pending opens: the lobby removes 4 expired pending opens from
// both maps, adds one to maps of 256 entries and deploys the table. Then the table runs InitTable,
// the jetton master replies, and the table stores its table wallet. The ready step removes the
// pending open from maps of 257 entries. The open minimum pays the gas and the forward fees of the
// lobby step, the deploy with the state init included, plus the InitTable minimum, which covers
// the rest of the chain.
get fun `test lobby#1 the worst path of the lobby step and the ready step with 256 pending opens uses at most GAS_OPEN_TABLE and GAS_READY_STEP`() {
    val lobby = lobbyWithPendingOpens(WORST_PENDING_OPENS);
    val tableIndex = WORST_PENDING_OPENS + 4;
    val result = openTable(lobby, opener(), validParams(), openMinimum());
    val table = openedTable(lobby, tableIndex);
    val minter = jettonMinter();
    val open = result.findTransaction<OpenTable>({ to: lobby.address })!;
    val ready = result.findTransaction<TableReady>({ to: lobby.address })!;
    expect(result).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(result).toHaveSuccessfulTx<TableReady>({ to: lobby.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    expect(tableOpenedEvents(result, lobby.address).size()).toEqual(1);
    // The open removed the 4 expired pending opens, and the TableReady of the table removed its own.
    expect(countOf(lobby.getPendingOpens())).toEqual(WORST_PENDING_OPENS);
    expect(countOf(openOrderOf(lobby))).toEqual(WORST_PENDING_OPENS);
    expect(open.getUsedGas() <= GAS_OPEN_TABLE).toBeTrue();
    expect(ready.getUsedGas() <= GAS_READY_STEP).toBeTrue();
    expectMessageSizeAtMost(open, 0, DEPLOY_MESSAGE_BITS, DEPLOY_MESSAGE_CELLS);
    expect(openMinimum() >= stepFeesOf(open) + minTonInitTable()).toBeTrue();
}

// The table sends its excess with TableReady to the lobby, and the lobby returns it to the opener.
// The jetton master refuses ReturnExcessesBack, so the table sends it no message other than the
// RequestWalletAddress.
get fun `test table#3 the wallet reply of a table that the lobby opened sends one TableReady to the lobby, and the lobby sends one ReturnExcessesBack to the opener and no message to the jetton master`() {
    val lobby = deployLobby(V010);
    val result = openTable(lobby, opener(), validParams(), grams("1"));
    val table = openedTable(lobby, 0);
    val minter = jettonMinter();
    val readyOpcode = reflect.serializationPrefixOf<TableReady>().0;
    expect(result).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(internalMessageCount(result, table.address, lobby.address, readyOpcode)).toEqual(1);
    expect(excessReturnCount(result, table.address, opener().address)).toEqual(0);
    expect(excessReturnCount(result, lobby.address, opener().address)).toEqual(1);
    expect(excessReturnCount(result, table.address, minter.address)).toEqual(0);
    expect(excessReturnCount(result, lobby.address, minter.address)).toEqual(0);
    expect(internalMessageCount(result, table.address, minter.address, null)).toEqual(1);
}

get fun `test lobby#1 a message with an unknown opcode fails with 0xFFFF and changes nothing`() {
    val lobby = deployLobby(V010);
    val before = lobby.snapshot();
    val body = beginCell().storeUint(0xDEADBEEF, 32).endCell();
    val result = lobby.sendAny(opener().address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: lobby.address, exitCode: 0xFFFF });
    expect(lobby.snapshot()).toEqual(before);
}

get fun `test lobby#1 a message with a body of fewer than 32 bits fails with 0xFFFF and changes nothing`() {
    val lobby = deployLobby(V010);
    val before = lobby.snapshot();
    val body = beginCell().storeUint(0xBEEF, 16).endCell();
    val result = lobby.sendAny(opener().address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: lobby.address, exitCode: 0xFFFF });
    expect(lobby.snapshot()).toEqual(before);
}

get fun `test lobby#1 a message with an unknown opcode and a body of more than 32 bits fails with 0xFFFF and changes nothing`() {
    val lobby = deployLobby(V010);
    val before = lobby.snapshot();
    val body = beginCell().storeUint(0xDEADBEEF, 32).storeUint(OPEN_QUERY_ID, 64).storeUint(0, 256).endCell();
    val result = lobby.sendAny(opener().address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: lobby.address, exitCode: 0xFFFF });
    expect(lobby.snapshot()).toEqual(before);
}

get fun `test lobby#1 an open stores a pending open with the opener, the queryId and the time under the table address`() {
    val lobby = deployLobby(V010);
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    val found = lobby.getPendingOpens().get(openedTable(lobby, 0).address);
    expect(found.isFound).toBeTrue();
    val pending = found.loadValue();
    expect(pending.opener == opener().address).toBeTrue();
    expect(pending.queryId).toEqual(OPEN_QUERY_ID);
    expect(pending.tableIndex).toEqual(0);
    expect(pending.openedAt).toEqual(testing.getNow());
    val order = openOrderOf(lobby).get(0);
    expect(order.isFound).toBeTrue();
    expect(order.loadValue() == openedTable(lobby, 0).address).toBeTrue();
}

fun countOf<K, V>(entries: map<K, V>): int {
    var count = 0;
    var r = entries.findFirst();
    while (r.isFound) {
        count += 1;
        r = entries.iterateNext(r);
    }
    return count;
}

get fun `test lobby#1 an open removes a pending open older than the open bounce window and keeps one that is not older`() {
    val lobby = deployLobby(V010);
    val start = testing.getNow();
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    testing.setNow(start + 1);
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    testing.setNow(start + 1 + OPEN_BOUNCE_WINDOW);
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    val opens = lobby.getPendingOpens();
    expect(opens.exists(openedTable(lobby, 0).address)).toBeFalse();
    expect(opens.exists(openedTable(lobby, 1).address)).toBeTrue();
    expect(opens.exists(openedTable(lobby, 2).address)).toBeTrue();
    val order = openOrderOf(lobby);
    expect(order.exists(0)).toBeFalse();
    expect(order.exists(1)).toBeTrue();
    expect(order.exists(2)).toBeTrue();
}

get fun `test lobby#1 an open removes at most 4 expired pending opens`() {
    val lobby = deployLobby(V010);
    val start = testing.getNow();
    repeat (5) {
        openUndelivered(lobby, opener(), validParams(), openMinimum());
    }
    testing.setNow(start + OPEN_BOUNCE_WINDOW + 1);
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    expect(countOf(lobby.getPendingOpens())).toEqual(2);
    expect(countOf(openOrderOf(lobby))).toEqual(2);
}

// The table addresses are hashes, so their order is not the order of the opens. The fresh
// opens continue until 4 of them have a smaller table address than the expired one.
get fun `test lobby#1 an expired pending open with a larger table address than 4 fresh ones is still removed by the next open`() {
    val lobby = deployLobby(V010);
    val start = testing.getNow();
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    val (_, expiredHash) = openedTable(lobby, 0).address.getWorkchainAndHash();
    testing.setNow(start + 1);
    var smaller = 0;
    var tableIndex = 1;
    while (smaller < 4) {
        openUndelivered(lobby, opener(), validParams(), openMinimum());
        val (_, hash) = openedTable(lobby, tableIndex).address.getWorkchainAndHash();
        if (hash < expiredHash) {
            smaller += 1;
        }
        tableIndex += 1;
    }
    testing.setNow(start + OPEN_BOUNCE_WINDOW + 1);
    openUndelivered(lobby, opener(), validParams(), openMinimum());
    val expired = openedTable(lobby, 0).address;
    expect(lobby.getPendingOpens().exists(expired)).toBeFalse();
    expect(openOrderOf(lobby).exists(0)).toBeFalse();
    expect(countOf(lobby.getPendingOpens())).toEqual(tableIndex);
}

// A stored pending open at `tableIndex` of a table that no open deployed.
fun storeOpen(mutate storage: LobbyStorage, tableIndex: int, openedAt: int) {
    val table = testing.treasury(format("table {}", tableIndex)).address;
    storage
        .pendingOpens
        .set(
            table,
            {
                opener: opener().address,
                queryId: OPEN_QUERY_ID,
                tableIndex: tableIndex,
                openedAt: openedAt,
            },
        );
    storage.openOrder.set(tableIndex, table);
}

// The deploy data holds orphan openOrder entries at the table indexes 0 and 2 (no pending open
// for their addresses) and 5 expired pending opens at 1, 3, 4, 5 and 6.
get fun `test lobby#1 the expiry walk removes orphan openOrder entries, does not count them and the open succeeds`() {
    testing.setNow(OPEN_BOUNCE_WINDOW * 2);
    var storage = newLobbyStorage(V010);
    storage.openOrder.set(0, testing.treasury("orphan 0").address);
    storage.openOrder.set(2, testing.treasury("orphan 2").address);
    storeOpen(mutate storage, 1, 0);
    storeOpen(mutate storage, 3, 0);
    storeOpen(mutate storage, 4, 0);
    storeOpen(mutate storage, 5, 0);
    storeOpen(mutate storage, 6, 0);
    storage.nextTableIndex = 7;
    val lobby = deployLobbyWith(storage);
    val result = openUndelivered(lobby, opener(), validParams(), openMinimum());
    val table = openedTable(lobby, 7);
    expect(result.at(0).outMessages.at<InitTable>(0).info.dest == table.address).toBeTrue();
    val order = openOrderOf(lobby);
    expect(order.exists(0)).toBeFalse();
    expect(order.exists(2)).toBeFalse();
    expect(order.exists(5)).toBeFalse();
    expect(order.exists(6)).toBeTrue();
    expect(order.exists(7)).toBeTrue();
    expect(countOf(order)).toEqual(2);
    val opens = lobby.getPendingOpens();
    expect(opens.exists(testing.treasury("table 6").address)).toBeTrue();
    expect(opens.exists(table.address)).toBeTrue();
    expect(countOf(opens)).toEqual(2);
}
