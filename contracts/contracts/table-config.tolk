// The start check (contracts/table.md, Start check).
import "table-errors"
import "table-storage"

// The config check: the code of the first failed item of 1 to 6, or null when each item passes:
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

// Builds the deploy data of a table with this origin and the initial state. Each contract file
// passes its own function, because the deploy data of TestGameTable also holds the queue.
type InitialRoot = (TableOrigin) -> cell

// The deploy data of GameTable: the origin and the references of TableStorage.
fun tableInitialRoot(origin: TableOrigin): cell {
    return TableStorage.fromState(TableState.initial(origin)).toCell();
}

// Item 7, the address check: the address of the table is the address of a deploy with this origin
// and the initial state.
fun checkInitialAddress(origin: TableOrigin, initialRoot: InitialRoot) {
    val initialAddress = AutoDeployAddress {
        stateInit: { code: contract.getCode(), data: initialRoot(origin) },
    }.calculateAddress();
    assert (initialAddress == contract.getAddress()) throw TableError.NotInitialState as int;
}
