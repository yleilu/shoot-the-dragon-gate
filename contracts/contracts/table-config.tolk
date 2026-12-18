// The start check (contracts/table.md, Start check).
import "table-errors"
import "table-storage"

// Throws the first failed check: 1000 DeckCount, 1001 MinPlayers, 1002 MaxSeats, 1003 MinAboveMax.
// WIP not final: docs/specs/contracts/table.md Start check item 6, tracked in M2 — no check of the initial state, so a direct deploy with a ledger that is not empty passes
fun TableConfig.check(self) {
    assert (self.deckCount >= 1 && self.deckCount <= 15) throw TableError.DeckCount as int;
    assert (self.minPlayers >= 2) throw TableError.MinPlayers as int;
    assert (self.maxSeats <= 10) throw TableError.MaxSeats as int;
    assert (self.minPlayers <= self.maxSeats) throw TableError.MinAboveMax as int;
}
// WIP end: docs/specs/contracts/table.md Start check item 6
