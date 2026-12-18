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

// Removes the expired pending opens among the first 4 entries of the map, so the work of one
// message stays limited (contracts/lobby.md, Failed deploy).
fun LobbyStorage.dropExpiredOpens(mutate self, now: int) {
    var entry = self.pendingOpens.findFirst();
    repeat (4) {
        if (!entry.isFound) {
            return;
        }
        val key = entry.getKey();
        val expired = now - entry.loadValue().openedAt > OPEN_BOUNCE_WINDOW;
        entry = self.pendingOpens.iterateNext(entry);
        if (expired) {
            self.pendingOpens.delete(key);
        }
    }
}
