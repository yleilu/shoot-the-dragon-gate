// table#3, the TON check and the excess return of each message with a minimum TON. The worst paths
// are in table-fees-gas.test.tolk, and the tests of a price change in table-fees-prices.test.tolk.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/table-messages"
import "@contracts/test-cards"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/fee-setup"
import "@tests/helpers/table-setup"

get fun `test table#3 a Join with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = deployTestTable({ minPlayers: 3 });
    expectTonFloor(table, player(1).address, joinBody(), minTonJoin());
}

get fun `test table#3 an accepted Join returns the excess to the payer with ReturnExcessesBack`() {
    val table = deployTestTable({ minPlayers: 3 });
    expectExcessReturned(table, player(1).address, joinBody(), minTonJoin());
}

get fun `test table#3 a Leave with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithSeat(), player(1).address, leaveBody(), minTonLeave());
}

get fun `test table#3 an accepted Leave returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithSeat(), player(1).address, leaveBody(), minTonLeave());
}

get fun `test table#3 SetNextCards with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = deployTestTable({});
    expectTonFloor(table, player(1).address, setNextCardsBody([]), minTonSetNextCards());
}

get fun `test table#3 an accepted SetNextCards returns the excess to the payer with ReturnExcessesBack`() {
    val table = deployTestTable({});
    expectExcessReturned(table, player(1).address, setNextCardsBody([]), minTonSetNextCards());
}

get fun `test table#3 a Shoot with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithTurn(), player(1).address, shootBody(), minTonShoot());
}

get fun `test table#3 an accepted Shoot returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithTurn(), player(1).address, shootBody(), minTonShoot());
}

get fun `test table#3 a Pass with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithTurn(), player(1).address, Pass {}.toCell(), minTonPass());
}

get fun `test table#3 an accepted Pass returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithTurn(), player(1).address, Pass {}.toCell(), minTonPass());
}

get fun `test table#3 a Timeout with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = tableWithExpiredTurn();
    expectTonFloor(table, maintainer().address, timeoutBodyOf(table), minTonTimeout());
}

get fun `test table#3 an accepted Timeout returns the excess to the maintainer with ReturnExcessesBack`() {
    val table = tableWithExpiredTurn();
    expectExcessReturned(table, maintainer().address, timeoutBodyOf(table), minTonTimeout());
}

get fun `test table#3 the safety factor is 1.5, rounded up to 1 nanoton`() {
    expect(withSafetyFactor(100)).toEqual(150);
    expect(withSafetyFactor(101)).toEqual(152);
    expect(withSafetyFactor(0)).toEqual(0);
}
