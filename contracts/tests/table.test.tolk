import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/bench"
import "@acton/testing/expect"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/ledger"
import "@contracts/shoe"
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

// provisional, not measured: bench.measure cannot run the random instructions (exit code 5).
// randomPick runs 3 of them: LTIME, ADDRAND and RAND.
const RANDOM_FUNCTIONS_GAS = 1000

// GameTable draws with randomPick, TestGameTable draws from the queue. A random draw costs at most
// this gas more than a queue draw: the walk of 51 steps (18318 gas, measured with bench.measure in
// Acton 1.2.1) plus RANDOM_FUNCTIONS_GAS, rounded up to 100. The bound subtracts no gas of the
// queue draw.
const RANDOM_DRAW_EXTRA_GAS = 19400

get fun `test table#3 a random draw costs at most RANDOM_DRAW_EXTRA_GAS more than a queue draw`() {
    val walk = bench.measure(
        "walk of 51 steps",
        fun() {
            val lastValueOnly: Shoe = { cardsLeft: 1, counts: 1 << (4 * 51) };
            return lastValueOnly.valueAt(0);
        },
    );
    expect(walk.result).toEqual(51);
    expect(walk.gasUsed + RANDOM_FUNCTIONS_GAS <= RANDOM_DRAW_EXTRA_GAS).toBeTrue();
}

// table#3, the worst path. The message with exactly `minimum` succeeds on TestGameTable, and the
// table balance after it is not less than before, less the storage fee. So the minimum covers the
// gas, the event fees and the excess. GameTable runs the same path with `draws` random draws, so
// the minimum must also cover the fees of TestGameTable plus the extra gas of those draws.
fun expectWorstPathCovered(
    table: TestGameTable,
    from: address,
    body: cell,
    minimum: int,
    draws: int,
): SendResultList {
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(from, body, { value: minimum, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
    val tx = result.findTransaction({ to: table.address })!;
    var gasFees = 0;
    val description = tx.description.load();
    if (description is TlbTransOrd) {
        val compute = description.computePh;
        if (compute is TlbTrComputeVm) {
            gasFees = compute.gasFees;
        }
    }
    expect(gasFees > 0).toBeTrue();
    val extraFee = mulDivCeil(draws * RANDOM_DRAW_EXTRA_GAS, gasFees, tx.getUsedGas());
    expect(minimum >= tx.totalFees.grams + extraFee).toBeTrue();
    return result;
}

// Expects the counts of the steps of the turn advance in `result`, and the cards left after it.
// A chain that reshuffles leaves more cards than the shoe held before it.
fun expectChain(
    result: SendResultList,
    table: TestGameTable,
    skips: int,
    removals: int,
    adjacent: int,
    cardsLeft: int,
) {
    expect(table.getShoe().cardsLeft).toEqual(cardsLeft);
    expect(eventsOf<TurnSkipped>(result, table.address)).toHaveLength(skips);
    expect(eventsOf<SeatRemoved>(result, table.address)).toHaveLength(removals);
    expect(eventsOf<RoundStarted>(result, table.address)).toHaveLength(adjacent + 1);
    expect(table.getUpkeepState().playerOnTurn != null).toBeTrue();
}

// 5 pairs of adjacent gates (ranks 0-1, 2-3, 4-5, 6-7, 8-9), then the gates of the last turn.
fun fiveAdjacentRoundsThen(gate1: int, gate2: int): array<int> {
    return [
        26,
        27,
        28,
        29,
        30,
        31,
        32,
        33,
        34,
        35,
        gate1,
        gate2,
    ];
}

// Seats p1 to p`funded`, who have balances. The Join of p2 deals 10 rounds with adjacent gates,
// then p1 gets the turn with the gates 12 and 22 (ranks 12 and 9). So the shoe holds 30 cards,
// and a later chain of rounds reshuffles it.
fun tableWithDrainedShoe(funded: int): TestGameTable {
    val table = deployTestTable({ fundedPlayers: funded });
    queueCards(
        table,
        [
            0,
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            13,
            14,
            15,
            16,
            17,
            18,
            19,
            20,
            12,
            22,
        ],
    );
    var index = 1;
    while (index <= funded) {
        table.sendJoin(player(index).address, { value: grams("1"), bounce: true });
        index += 1;
    }
    expect(table.getShoe().cardsLeft).toEqual(30);
    return table;
}

// Seats the players after p`funded` up to 10 seats. They have no balance, so each one is short.
fun seatShortPlayers(table: TestGameTable, funded: int) {
    var index = funded + 1;
    while (index <= 10) {
        table.sendJoin(player(index).address, { value: grams("1"), bounce: true });
        index += 1;
    }
}

// Queues `cards`, then `from` sends `body` with 1 TON. Expects success.
fun playWith(table: TestGameTable, from: address, body: cell, cards: array<int>) {
    queueCards(table, cards);
    expect(
        table.sendAny(from, body, { value: grams("1"), bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
}

fun shootBodyOf(bet: int): cell {
    return Shoot {
        bet: bet,
        choice: null,
    }.toCell();
}

get fun `test table#3 the minimum TON of Join covers its worst path`() {
    // 10 seats and 10 minimum players. The 10th Join deals 15 rounds with adjacent gates (a
    // reshuffle before round 15), then p6 gets the turn with the gates 32 and 38 (ranks 6 and 12).
    // p4 has 100 blinds, so p4 can bet the whole pot later.
    val table = deployTestTable({
        fundedPlayers: 11,
        minPlayers: 10,
        richPlayer: 4,
        richBalance: 100 * TEST_BLIND,
    });
    var index = 1;
    while (index <= 9) {
        table.sendJoin(player(index).address, { value: grams("1"), bounce: true });
        index += 1;
    }
    var deal: array<int> = [];
    var suit = 0;
    while (suit < 2) {
        var rank = 0;
        while (rank < 12) {
            deal.push(13 * suit + rank);
            rank += 1;
        }
        suit += 1;
    }
    appendAll(
        mutate deal,
        [
            26,
            27,
            28,
            29,
            30,
            31,
            32,
            38,
        ],
    );
    playWith(table, player(10).address, joinBody(), deal);
    // p6 to p9 each bet 450 and hit a post, so each balance of 900 goes to 0. Each queue holds
    // the third card, then the gates of the next player.
    playWith(table, player(6).address, shootBodyOf(450), [45, 33, 51]);
    playWith(table, player(7).address, shootBodyOf(450), [46, 0, 8]);
    playWith(table, player(8).address, shootBodyOf(450), [21, 1, 9]);
    playWith(table, player(9).address, shootBodyOf(450), [14, 2, 10]);
    index = 6;
    while (index <= 9) {
        expect(table.getBalance(player(index).address)).toEqual(0);
        index += 1;
    }
    // p10 and p1 to p3 pass. p4 (gates 7 and 16, ranks 7 and 3) bets the whole pot and wins
    // with 43 (rank 4). The pot ends, so each seat has `paid` false. The third card of p4
    // brings the shoe below half.
    playWith(table, player(10).address, Pass {}.toCell(), [4, 12]);
    playWith(table, player(1).address, Pass {}.toCell(), [5, 13]);
    playWith(table, player(2).address, Pass {}.toCell(), [6, 15]);
    playWith(table, player(3).address, Pass {}.toCell(), [7, 16]);
    val potEnd = shootBodyOf(table.getLedger().pot);
    playWith(table, player(4).address, potEnd, [43, 17, 23]);
    // The pot holds only the blind that p5 paid at the turn start after the pot end.
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    // p5 leaves on turn. 9 seats stay, no turn waits.
    playWith(table, player(5).address, leaveBody(), []);
    expect(table.getUpkeepState().playerOnTurn == null).toBeTrue();
    expect(table.getShoe().cardsLeft).toEqual(25);
    // The Join of p11 skips p6 to p9, reshuffles before round 1, then deals 5 rounds with
    // adjacent gates (p10, p11, p1, p2, p3) and the last turn of p4. Each of these 6 seats pays
    // a blind.
    queueCards(
        table,
        [
            18,
            19,
            26,
            27,
            28,
            29,
            34,
            35,
            36,
            37,
            39,
            44,
        ],
    );
    val result = expectWorstPathCovered(table, player(11).address, joinBody(), MIN_TON_JOIN, 12);
    expectChain(
        result,
        table,
        4,
        0,
        5,
        40,
    );
    expect(table.getUpkeepState().playerOnTurn! == player(4).address).toBeTrue();
    expect(eventsOf<BalanceChanged>(result, table.address)).toHaveLength(6);
}

// p1 is on turn. p1 and p2 have balances, p3 to p10 are short.
fun tableForShootOrPass(): TestGameTable {
    val table = tableWithDrainedShoe(2);
    seatShortPlayers(table, 2);
    return table;
}

get fun `test table#3 the minimum TON of Shoot covers its worst path`() {
    val table = tableForShootOrPass();
    // The third card 36 (rank 10) wins the bet of the whole pot, so the pot ends and each seat
    // pays its blind again.
    var cards = [36];
    appendAll(mutate cards, fiveAdjacentRoundsThen(39, 45));
    queueCards(table, cards);
    val body = Shoot {
        bet: table.getLedger().pot,
        choice: null,
    }.toCell();
    val result = expectWorstPathCovered(table, player(1).address, body, MIN_TON_SHOOT, 13);
    expect(eventsOf<PotEnded>(result, table.address)).toHaveLength(1);
    // 29 cards after the third card, a reshuffle before round 3, then 4 rounds from 52 cards.
    expectChain(
        result,
        table,
        8,
        8,
        5,
        44,
    );
}

get fun `test table#3 the minimum TON of Pass covers its worst path`() {
    val table = tableForShootOrPass();
    queueCards(table, fiveAdjacentRoundsThen(39, 45));
    val result = expectWorstPathCovered(
        table,
        player(1).address,
        Pass {}.toCell(),
        MIN_TON_PASS,
        12,
    );
    // A reshuffle before round 4, then 3 rounds from 52 cards.
    expectChain(
        result,
        table,
        8,
        8,
        5,
        46,
    );
}

get fun `test table#3 the minimum TON of Leave covers its worst path`() {
    // p1 on turn leaves. p2 and p3 have balances, so the chain keeps 2 seats after the removals.
    val table = tableWithDrainedShoe(3);
    seatShortPlayers(table, 3);
    queueCards(table, fiveAdjacentRoundsThen(39, 45));
    val result = expectWorstPathCovered(table, player(1).address, leaveBody(), MIN_TON_LEAVE, 12);
    // The Leave removes p1, then the chain removes p4 to p10. A reshuffle before round 4.
    expectChain(
        result,
        table,
        7,
        8,
        5,
        46,
    );
}

get fun `test table#3 the minimum TON of Timeout covers its worst path`() {
    // The first Timeout of p1, then a Pass of p2 and of p3, so p1 is on turn again with one
    // Timeout. The second Timeout removes p1.
    val table = tableWithDrainedShoe(3);
    queueCards(
        table,
        [
            39,
            45,
            40,
            46,
            41,
            47,
        ],
    );
    testing.setNow(table.getUpkeepState().turnDeadline);
    val first = Timeout { roundId: table.getUpkeepState().roundId }.toCell();
    table.sendAny(maintainer().address, first, { value: grams("1"), bounce: true });
    table.sendPass(player(2).address, { value: grams("1"), bounce: true });
    table.sendPass(player(3).address, { value: grams("1"), bounce: true });
    seatShortPlayers(table, 3);
    queueCards(table, fiveAdjacentRoundsThen(42, 48));
    testing.setNow(table.getUpkeepState().turnDeadline);
    val body = Timeout { roundId: table.getUpkeepState().roundId }.toCell();
    val result = expectWorstPathCovered(table, maintainer().address, body, MIN_TON_TIMEOUT, 12);
    // The shoe holds 24 cards, so the chain reshuffles before round 1.
    expectChain(
        result,
        table,
        7,
        8,
        5,
        40,
    );
}

get fun `test table#3 the minimum TON of SetNextCards covers its worst path`() {
    // 32 cards, the longest list, so each check loop runs 32 times.
    val table = deployTestTable({});
    var cards: array<int> = [];
    var value = 0;
    while (value < MAX_NEXT_CARDS) {
        cards.push(value);
        value += 1;
    }
    val body = SetNextCards { cards: nextCardsOf(cards) as Cell<NextCards> }.toCell();
    expectWorstPathCovered(table, player(1).address, body, MIN_TON_SET_NEXT_CARDS, 0);
    expect(table.getShoe().cardsLeft).toEqual(52);
}
