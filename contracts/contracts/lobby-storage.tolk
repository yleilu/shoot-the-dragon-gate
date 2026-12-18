// The storage of GameLobby (contracts/lobby.md, Terms).
import "lobby-messages"
import "table-storage"

// A pending open is older than this window when it expires (seconds).
const OPEN_BOUNCE_WINDOW = 86400

struct PendingOpen {
    opener: address
    queryId: uint64
    openedAt: uint32 // block time of the open
}

struct LobbyStorage {
    version: Version
    jettonMaster: address
    maintainer: address
    nextTableIndex: uint64                  // starts at 0
    pendingOpens: map<address, PendingOpen> // key: table address
    openOrder: map<uint64, address>         // key: table index, value: table address
}

// The config of the table that the lobby opens with `params` at `tableIndex`.
fun LobbyStorage.tableConfig(self, params: TableParams, tableIndex: int): TableConfig {
    return {
        version: self.version,
        origin: TableOrigin {
            lobby: contract.getAddress(),
            tableIndex: tableIndex,
        }.toCell(),
        jettonMaster: self.jettonMaster,
        maintainer: self.maintainer,
        blind: params.blind,
        turnTime: params.turnTime,
        deckCount: params.deckCount,
        minPlayers: params.minPlayers,
        maxSeats: params.maxSeats,
    };
}

// Walks openOrder from the smallest table index. Removes up to 4 expired pending opens from both
// maps, and stops at the first pending open inside the open bounce window (contracts/lobby.md,
// Failed deploy). The table indexes rise with time, so the walk meets the oldest opens first.
fun LobbyStorage.dropExpiredOpens(mutate self, now: int) {
    repeat (4) {
        val oldest = self.openOrder.findFirst();
        if (!oldest.isFound) {
            return;
        }
        val table = oldest.loadValue();
        if (now - self.pendingOpens.mustGet(table).openedAt <= OPEN_BOUNCE_WINDOW) {
            return;
        }
        self.removePendingOpen(table, oldest.getKey());
    }
}

// Stores a pending open in both maps: under the table address and under the table index.
fun LobbyStorage.addPendingOpen(
    mutate self,
    table: address,
    tableIndex: uint64,
    pending: PendingOpen,
) {
    self.pendingOpens.set(table, pending);
    self.openOrder.set(tableIndex, table);
}

// Removes a pending open from both maps. The bounce handler and the expiry walk call it.
fun LobbyStorage.removePendingOpen(mutate self, table: address, tableIndex: uint64) {
    self.pendingOpens.delete(table);
    self.openOrder.delete(tableIndex);
}
