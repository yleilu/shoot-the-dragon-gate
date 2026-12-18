// The start check (contracts/table.md, Start check).
import "table-errors"
import "table-storage"

// The code of the first failed item of 1 to 6, or null when each item passes:
// 1000 DeckCount, 1001 MinPlayers, 1002 MaxSeats, 1003 MinAboveMax, 1005 BlindZero, 1006 TurnTimeTooLong.
fun TableConfig.firstError(self): int? {
    if (self.deckCount < 1 || self.deckCount > 15) {
        return TableError.DeckCount as int;
    }
    if (self.minPlayers < 2) {
        return TableError.MinPlayers as int;
    }
    if (self.maxSeats > 10) {
        return TableError.MaxSeats as int;
    }
    if (self.minPlayers > self.maxSeats) {
        return TableError.MinAboveMax as int;
    }
    if (self.blind == 0) {
        return TableError.BlindZero as int;
    }
    if (self.turnTime > 3600) {
        return TableError.TurnTimeTooLong as int;
    }
    return null;
}

// Builds the deploy data of a table with this config and the initial state. Each contract file
// passes its own function, because the deploy data of TestGameTable also holds the queue.
type InitialRoot = (TableConfig) -> cell

// The deploy data of GameTable: the three references of TableStorage.
fun tableInitialRoot(config: TableConfig): cell {
    return TableStorage.fromState(TableState.initial(config)).toCell();
}

// Item 7: the address of the table is the address of a deploy with this config and the initial
// state. Valid only after items 1 to 6 pass.
fun checkInitialAddress(config: TableConfig, initialRoot: InitialRoot) {
    val initialAddress = AutoDeployAddress {
        stateInit: { code: contract.getCode(), data: initialRoot(config) },
    }.calculateAddress();
    assert (initialAddress == contract.getAddress()) throw TableError.NotInitialState as int;
}

// Items 1 to 6, then item 7. Item 7 builds a full shoe, so it runs only for a valid deck count.
fun runStartCheck(config: TableConfig, initialRoot: InitialRoot) {
    val error = config.firstError();
    assert (error == null) throw error!;
    checkInitialAddress(config, initialRoot);
}
