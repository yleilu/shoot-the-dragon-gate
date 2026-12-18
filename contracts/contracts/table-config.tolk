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

// WIP not final: docs/specs/contracts/table.md Start check item 7, tracked in M2 — no check of the initial state, so a direct deploy with a ledger that is not empty passes
fun TableConfig.check(self) {
    val error = self.firstError();
    assert (error == null) throw error!;
}
// WIP end: docs/specs/contracts/table.md Start check item 7
