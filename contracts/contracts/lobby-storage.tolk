// The storage of GameLobby (contracts/lobby.md, Terms).
import "lobby-messages"
import "table-storage"

// A pending open is older than this window when it expires (seconds).
const OPEN_BOUNCE_WINDOW = 86400

struct PendingOpen {
    opener: address
    queryId: uint64
    tableIndex: uint64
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
// An openOrder entry whose address has no pending open is removed and does not count, so the walk
// never throws.
fun LobbyStorage.dropExpiredOpens(mutate self, now: int) {
    var removed = 0;
    while (removed < 4) {
        val oldest = self.openOrder.findFirst();
        if (!oldest.isFound) {
            return;
        }
        val table = oldest.loadValue();
        val found = self.pendingOpens.get(table);
        if (!found.isFound) {
            self.openOrder.delete(oldest.getKey());
        } else {
            val pending = found.loadValue();
            if (now - pending.openedAt <= OPEN_BOUNCE_WINDOW) {
                return;
            }
            self.removePendingOpen(table, pending);
            removed += 1;
        }
    }
}

// Stores a pending open in both maps: under the table address, and the table address under the
// table index of the pending open.
fun LobbyStorage.addPendingOpen(mutate self, table: address, pending: PendingOpen) {
    self.pendingOpens.set(table, pending);
    self.openOrder.set(pending.tableIndex, table);
}

// Removes the pending open of `table` from both maps. It deletes the openOrder entry by the table
// index of `pending`, so it needs no scan. The bounce handler reads `pending` from pendingOpens by
// the address of the bounce sender, then calls this function.
fun LobbyStorage.removePendingOpen(mutate self, table: address, pending: PendingOpen) {
    self.pendingOpens.delete(table);
    self.openOrder.delete(pending.tableIndex);
}
