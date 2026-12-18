// The deploy of the lobby and the shared helpers of the lobby tests.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/transaction"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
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

// The table that the lobby opens with `params` at `tableIndex`. The generated
// `GameLobby.getTableAddress` passes `params` as one stack entry, but the getter takes its fields
// as five entries. So this helper passes each field.
fun openedTable(lobby: GameLobby, params: TableParams, tableIndex: int): GameTable {
    val table: address = net.runGetMethod(
        lobby.address,
        "get_table_address",
        [
            params.blind,
            params.turnTime,
            params.deckCount,
            params.minPlayers,
            params.maxSeats,
            tableIndex,
        ],
    );
    return GameTable.fromAddress(table);
}

// The values of all getters of the lobby. A rejection test compares them before and after.
struct LobbySnapshot {
    version: (int, int, int)
    nextTableIndex: int
    pendingOpens: map<address, PendingOpen>
}

fun GameLobby.snapshot(self): LobbySnapshot {
    return {
        version: self.getVersion(),
        nextTableIndex: self.getNextTableIndex(),
        pendingOpens: self.getPendingOpens(),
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
