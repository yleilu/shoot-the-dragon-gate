import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/ledger"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/table-setup"

// The sum of all balances. Test helper: the contract keeps no such sum.
fun sumOfBalances(ledger: Ledger, players: array<address>): int {
    var sum = 0;
    var index = 0;
    while (index < players.size()) {
        sum += ledger.balanceOf(players.get(index));
        index += 1;
    }
    return sum;
}

fun emptyLedger(): Ledger {
    return {
        tableWallet: null,
        balances: createEmptyMap<address, coins>(),
        pot: 0,
        acceptedTotal: 0,
        withdrawnTotal: 0,
        nextQueryId: 0,
        withdrawsInFlight: createEmptyMap<uint64, InFlightWithdraw>(),
    };
}

get fun `test table#1 a move to the pot keeps the ledger equation`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    var ledger = emptyLedger();
    ledger.balances.set(a, 300);
    ledger.balances.set(b, 200);
    ledger.acceptedTotal = 500;
    ledger.payToPot(a, 100);
    ledger.payFromPot(b, 50);
    expect(ledger.balanceOf(a)).toEqual(200);
    expect(ledger.balanceOf(b)).toEqual(250);
    expect(ledger.pot).toEqual(50);
    val sum = sumOfBalances(ledger, [a, b]);
    expect(sum + ledger.pot).toEqual(ledger.acceptedTotal - ledger.withdrawnTotal);
}

get fun `test table#1 a balance of 0 has no map entry`() {
    val a = testing.treasury("a").address;
    var ledger = emptyLedger();
    ledger.balances.set(a, 300);
    ledger.acceptedTotal = 300;
    ledger.payToPot(a, 300);
    expect(ledger.balances.exists(a)).toBeFalse();
    expect(ledger.balanceOf(a)).toEqual(0);
    expect(ledger.pot).toEqual(300);
}

fun expectNewTable(round: RoundView, ledger: LedgerView, seats: map<uint32, Seat>, shoe: ShoeView) {
    expect(round.roundId).toEqual(0);
    expect(round.turn == null).toBeTrue();
    expect(ledger.pot).toEqual(0);
    expect(seats).toBeEmpty();
    expect(shoe.cardsLeft).toEqual(shoe.fullSize);
}

get fun `test table#1 a new table has round id 0, a pot of 0, no seat, no turn and a full shoe`() {
    val test = deployTestTable({});
    expectNewTable(test.getRound(), test.getLedger(), test.getSeats(), test.getShoe());
    val game = deployGameTable({}, TEST_SEED);
    expectNewTable(game.getRound(), game.getLedger(), game.getSeats(), game.getShoe());
}

get fun `test table#1 a message with an unknown opcode fails with 0xFFFF and changes nothing`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val body = beginCell().storeUint(0xDEADBEEF, 32).endCell();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 0xFFFF });
    expect(table.snapshot()).toEqual(before);
}

get fun `test table#1 a message with an empty body succeeds`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val topUp = createMessage({ bounce: true, value: grams("1"), dest: table.address });
    val result = net.send(player(1).address, topUp);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(table.snapshot()).toEqual(before);
}

get fun `test table#1 each getter returns the deploy data`() {
    val table = deployTestTable({});
    val config = table.getConfig();
    expect(config.version.major).toEqual(0);
    expect(config.jettonMaster == jettonMaster().address).toBeTrue();
    expect(config.maintainer == maintainer().address).toBeTrue();
    expect(config.blind).toEqual(TEST_BLIND);
    expect(config.turnTime).toEqual(60);
    expect(config.deckCount).toEqual(1);
    expect(config.minPlayers).toEqual(2);
    expect(config.maxSeats).toEqual(10);
    val (major, minor, patch) = table.getVersion();
    expect(major).toEqual(0);
    expect(minor).toEqual(1);
    expect(patch).toEqual(0);
    expect(table.getTableWallet() == null).toBeTrue();
    val ledger = table.getLedger();
    expect(ledger.pot).toEqual(0);
    expect(ledger.acceptedTotal).toEqual(10 * 10 * TEST_BLIND);
    expect(ledger.withdrawnTotal).toEqual(0);
    expect(table.getBalances()).toHaveLength(10);
    expect(table.getBalance(player(1).address)).toEqual(10 * TEST_BLIND);
    expect(table.getBalance(testing.treasury("stranger").address)).toEqual(0);
    expect(table.getSeats()).toBeEmpty();
    val round = table.getRound();
    expect(round.roundId).toEqual(0);
    expect(round.turn == null).toBeTrue();
    expect(round.cursor).toEqual(0);
    val shoe = table.getShoe();
    expect(shoe.cardsLeft).toEqual(52);
    expect(shoe.fullSize).toEqual(52);
    expect(table.getWithdrawsInFlight()).toBeEmpty();
    val upkeep = table.getUpkeepState();
    expect(upkeep.roundId).toEqual(0);
    expect(upkeep.playerOnTurn == null).toBeTrue();
    expect(upkeep.turnDeadline).toEqual(0);
}

fun joinBody(): cell {
    return Join {}.toCell();
}

get fun `test table#3 a Join with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = deployTestTable({ minPlayers: 3 });
    expectTonFloor(table, player(1).address, joinBody(), MIN_TON_JOIN);
}

get fun `test table#3 an accepted Join returns the excess to the payer with ReturnExcessesBack`() {
    val table = deployTestTable({ minPlayers: 3 });
    expectExcessReturned(table, player(1).address, joinBody(), MIN_TON_JOIN);
}

fun leaveBody(): cell {
    return Leave {}.toCell();
}

// The sender of the Leave has a seat, so the minimum check runs and the exact minimum passes.
fun tableWithSeat(): TestGameTable {
    val table = deployTestTable({ minPlayers: 3 });
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    return table;
}

get fun `test table#3 a Leave with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithSeat(), player(1).address, leaveBody(), MIN_TON_LEAVE);
}

get fun `test table#3 an accepted Leave returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithSeat(), player(1).address, leaveBody(), MIN_TON_LEAVE);
}

// An empty list passes the checks of SetNextCards, so only the TON check can fail.
fun setNextCardsBody(): cell {
    return SetNextCards {
        cards: NextCards {
            count: 0,
            values: beginCell().storeUint(0, 192).endCell().beginParse() as bits192,
        }.toCell(),
    }.toCell();
}

get fun `test table#3 SetNextCards with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = deployTestTable({});
    expectTonFloor(table, player(1).address, setNextCardsBody(), MIN_TON_SET_NEXT_CARDS);
}

get fun `test table#3 an accepted SetNextCards returns the excess to the payer with ReturnExcessesBack`() {
    val table = deployTestTable({});
    expectExcessReturned(table, player(1).address, setNextCardsBody(), MIN_TON_SET_NEXT_CARDS);
}

get fun `test table#2 the UpkeepState event equals get_upkeep_state`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(table, [2, 9]);
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    val result = table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    val event = expectEvent<UpkeepState>(result, table.address);
    val upkeep = table.getUpkeepState();
    expect(event).toEqual(upkeep);
    // The values are those of a waiting turn, not of an empty table.
    expect(upkeep.roundId).toEqual(1);
    expect(upkeep.playerOnTurn! == player(1).address).toBeTrue();
}

get fun `test table#2 two adjacent re-deals in one Join send one UpkeepState for each round`() {
    val table = deployTestTable({ minPlayers: 2 });
    // p1: ranks 1 and 2. p2: ranks 5 and 6. p1 again: ranks 2 and 9 of suit 2.
    queueCards(
        table,
        [
            1,
            2,
            18,
            19,
            28,
            35,
        ],
    );
    val p1 = player(1).address;
    table.sendJoin(p1, { value: MIN_TON_JOIN, bounce: true });
    val result = table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val seatAdded = reflect.serializationPrefixOf<SeatAdded>().0;
    val balance = reflect.serializationPrefixOf<BalanceChanged>().0;
    val pot = reflect.serializationPrefixOf<PotChanged>().0;
    val started = reflect.serializationPrefixOf<RoundStarted>().0;
    val ended = reflect.serializationPrefixOf<RoundEnded>().0;
    val upkeep = reflect.serializationPrefixOf<UpkeepState>().0;
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            seatAdded,
            balance,
            pot,
            started,
            ended,
            upkeep,
            balance,
            pot,
            started,
            ended,
            upkeep,
            started,
            upkeep,
        ],
    );
    val events = eventsOf<UpkeepState>(result, table.address);
    // A re-deal leaves no turn waiting.
    expect(events.get(0).roundId).toEqual(1);
    expect(events.get(0).playerOnTurn == null).toBeTrue();
    expect(events.get(0).turnDeadline).toEqual(0);
    expect(events.get(1).roundId).toEqual(2);
    expect(events.get(1).playerOnTurn == null).toBeTrue();
    expect(events.get(1).turnDeadline).toEqual(0);
    // The last event equals the getter.
    expect(events.get(2)).toEqual(table.getUpkeepState());
    expect(events.get(2).roundId).toEqual(3);
    expect(events.get(2).playerOnTurn! == p1).toBeTrue();
}

// A Shoot of one blind. The gate ranks differ, so the choice is not needed.
fun shootBody(): cell {
    return Shoot {
        bet: TEST_BLIND,
        choice: null,
    }.toCell();
}

// p1 is on turn with the gates 3 and 9, so the Shoot of p1 passes all checks before the TON check.
// The queue also holds the third card and the gates of p2.
fun tableWithTurn(): TestGameTable {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [3, 9, 18, 28, 35],
    );
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    return table;
}

get fun `test table#3 a Shoot with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithTurn(), player(1).address, shootBody(), MIN_TON_SHOOT);
}

get fun `test table#3 an accepted Shoot returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithTurn(), player(1).address, shootBody(), MIN_TON_SHOOT);
}

get fun `test table#3 a Pass with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    expectTonFloor(tableWithTurn(), player(1).address, Pass {}.toCell(), MIN_TON_PASS);
}

get fun `test table#3 an accepted Pass returns the excess to the payer with ReturnExcessesBack`() {
    expectExcessReturned(tableWithTurn(), player(1).address, Pass {}.toCell(), MIN_TON_PASS);
}

// The turn of p1 is expired, so a Timeout of the maintainer passes all checks before the TON check.
fun tableWithExpiredTurn(): TestGameTable {
    val table = tableWithTurn();
    testing.setNow(table.getUpkeepState().turnDeadline);
    return table;
}

get fun `test table#3 a Timeout with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = tableWithExpiredTurn();
    val body = Timeout { roundId: table.getUpkeepState().roundId }.toCell();
    expectTonFloor(table, maintainer().address, body, MIN_TON_TIMEOUT);
}

get fun `test table#3 an accepted Timeout returns the excess to the maintainer with ReturnExcessesBack`() {
    val table = tableWithExpiredTurn();
    val body = Timeout { roundId: table.getUpkeepState().roundId }.toCell();
    expectExcessReturned(table, maintainer().address, body, MIN_TON_TIMEOUT);
}
