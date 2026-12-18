// The test-only parts of TestGameTable. Only TestGameTable.tolk imports this file.
import "table-storage"

// The root cell of TestGameTable: the three references of TableStorage and the next-card queue.
struct TestTableStorage {
    config: Cell<TableConfig>
    ledger: Cell<Ledger>
    game: Cell<GameState>
    nextCards: cell
}
