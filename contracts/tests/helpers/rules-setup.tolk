import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/table-messages"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/table-setup"

// Shoot limits. A table with p1 and p2 joined and the queue `cards`. The table index sets the
// address: two tables with the same index are the same table.
fun joinedTable(opts: TableOptions, cards: array<int>, players: int = 2): TestGameTable {
    val table = deployTestTable(opts);
    queueCards(table, cards);
    var i = 1;
    while (i <= players) {
        table.sendJoin(player(i).address, { value: minTonJoin(), bounce: true });
        i += 1;
    }
    return table;
}
