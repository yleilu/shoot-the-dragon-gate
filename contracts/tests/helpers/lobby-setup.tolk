// The deploy of the lobby and the shared helpers of the lobby tests.
import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/tlb/maybe"
import "@acton/types/big_array"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "table-setup"

const OPEN_QUERY_ID = 77

// Valid parameters: each item 1 to 6 of the start check passes.
fun validParams(): TableParams {
    return {
        blind: TEST_BLIND,
        turnTime: 60,
        deckCount: 1,
        minPlayers: 2,
        maxSeats: 10,
    };
}

fun opener(): Treasury {
    return testing.treasury("opener");
}

// The storage of a new lobby with `version`, the jetton master and the maintainer.
fun newLobbyStorage(version: Version): LobbyStorage {
    return {
        version: version,
        jettonMaster: jettonMinter().address,
        maintainer: maintainer().address,
        nextTableIndex: 0,
        pendingOpens: createEmptyMap<address, PendingOpen>(),
        openOrder: createEmptyMap<uint64, address>(),
    };
}

// Deploys the jetton master, then a lobby with `storage` as its deploy data.
fun deployLobbyWith(storage: LobbyStorage): GameLobby {
    deployJetton();
    val lobby = GameLobby.fromStorage(storage);
    expect(
        lobby.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: lobby.address });
    return lobby;
}

// Deploys the jetton master, then a new lobby with `version`.
fun deployLobby(version: Version): GameLobby {
    return deployLobbyWith(newLobbyStorage(version));
}

fun openBody(params: TableParams): cell {
    return OpenTable {
        queryId: OPEN_QUERY_ID,
        params: params,
    }.toCell();
}

// `from` sends a bounceable OpenTable with `params` and `value` TON to `lobby`.
fun openTable(lobby: GameLobby, from: Treasury, params: TableParams, value: int): SendResultList {
    return lobby.sendAny(from.address, openBody(params), { value: value, bounce: true });
}

// `from` sends the OpenTable of `openTable` in one transaction. The deploy stays undelivered, so the
// pending open stays until a bounce or its expiry.
fun openUndelivered(
    lobby: GameLobby,
    from: Treasury,
    params: TableParams,
    value: int,
): SendResultList {
    val open = createMessage({
        bounce: true,
        value: value,
        dest: lobby.address,
        body: openBody(params),
    });
    val result: SendResultList = BigArray<SendResult>.createFromArray(
        [testing.processSingleTraceStep(from.address, open)],
    );
    expect(result).toHaveSuccessfulTx<OpenTable>({ to: lobby.address });
    return result;
}

// `from` sends the OpenTable of `openTable`. The lobby step and the deploy run. The
// RequestWalletAddress of the table stays undelivered, so the table sends no TableReady yet.
fun openUntilDeploy(
    lobby: GameLobby,
    from: Treasury,
    params: TableParams,
    value: int,
): SendResultList {
    val open = createMessage({
        bounce: true,
        value: value,
        dest: lobby.address,
        body: openBody(params),
    });
    val table = lobby.getTableAddress(lobby.getNextTableIndex());
    val cursor = testing.createTraceIterationCursor(from.address, open);
    val result = cursor.executeTill<InitTable>({ to: table });
    cursor.close();
    expect(result).toHaveSuccessfulTx<InitTable>({ from: lobby.address });
    return result;
}

fun tableReadyBody(tableIndex: int): cell {
    return TableReady { tableIndex: tableIndex }.toCell();
}

// The TableOpened events of `lobby` in `result`, in the order of the transactions.
fun tableOpenedEvents(result: SendResultList, lobby: address): array<TableOpened> {
    return eventsOf<TableOpened>(result, lobby);
}

// The one transaction of `result` on `account` whose in message is a Msg, as a list of one.
fun stepOf<Msg>(result: SendResultList, account: address): SendResultList {
    val prefix = reflect.serializationPrefixOf<Msg>().0;
    var index = 0;
    while (index < result.size()) {
        val step = result.at(index);
        val tx = step.tx.load();
        val inMsg = tx.messages.load().inMsg.unwrap().load();
        val opcode = inMsg.loadOpcode();
        if (tx.getAccountAddress() == account && opcode != null && opcode == prefix) {
            return BigArray<SendResult>.createFromArray([step]);
        }
        index += 1;
    }
    throw 999;
}

// The table that the lobby opens at `tableIndex`.
fun openedTable(lobby: GameLobby, tableIndex: int): GameTable {
    return GameTable.fromAddress(lobby.getTableAddress(tableIndex));
}

// The values of all getters of the lobby. A rejection test compares them before and after.
struct LobbySnapshot {
    version: (int, int, int)
    nextTableIndex: int
    pendingOpens: map<address, PendingOpen>
    openOrder: map<uint64, address>
}

fun GameLobby.snapshot(self): LobbySnapshot {
    return {
        version: self.getVersion(),
        nextTableIndex: self.getNextTableIndex(),
        pendingOpens: self.getPendingOpens(),
        openOrder: openOrderOf(self),
    };
}

// Whether an active contract runs at `addr`.
fun isDeployed(addr: address): bool {
    val account = testing.getAccountState(addr);
    if (account == null) {
        return false;
    }
    return account.storage.state is TlbAccountStateActive;
}

// The openOrder map of the stored lobby. Test helper: the lobby has no getter for it.
fun openOrderOf(lobby: GameLobby): map<uint64, address> {
    val account = testing.getAccountState(lobby.address)!;
    val state = account.storage.state;
    assert (state is TlbAccountStateActive) throw 999;
    return LobbyStorage.fromCell(state.stateInit.data!).openOrder;
}
