import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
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
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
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

get fun `test table#1 a credit adds to the balance and to acceptedTotal, and a credit of 0 adds no map entry`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    var ledger = emptyLedger();
    ledger.credit(a, 300);
    ledger.credit(a, 200);
    ledger.credit(b, 0);
    expect(ledger.balanceOf(a)).toEqual(500);
    expect(ledger.balances.exists(b)).toBeFalse();
    expect(ledger.acceptedTotal).toEqual(500);
    expect(sumOfBalances(ledger, [a, b]) + ledger.pot).toEqual(ledger.acceptedTotal);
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

// WIP not final: docs/specs/contracts/table.md Message checks, tracked in M2 — placeholder test: Task 14 replaces it with the withdraw tests
get fun `test table#1 a Withdraw fails with 0xFFFF and changes nothing while no handler exists`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val body: cell = Withdraw { amount: TEST_BLIND }.toCell();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 0xFFFF });
    expect(table.snapshot()).toEqual(before);
}

// WIP end: docs/specs/contracts/table.md Message checks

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
    expect(config.jettonMaster == jettonMinter().address).toBeTrue();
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
    expect(table.getTableWallet()! == jettonMinter().getWalletAddress(table.address)).toBeTrue();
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

// Both deploys must start.
fun expectDeployStarts(opts: TableOptions) {
    val test = newTestTable(opts);
    expect(
        test.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: test.address });
    val game = newGameTable(opts, TEST_SEED);
    expect(
        game.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: game.address });
}

get fun `test table#1 round#4 a direct deploy with a blind of 0 fails with 1005 and changes nothing`() {
    expectDeployFails({ blind: 0 }, 1005);
    expectDeployStarts({ blind: 1 });
}

get fun `test table#1 a direct deploy with a turn time of 3601 fails with 1006 and changes nothing`() {
    expectDeployFails({ turnTime: 3601 }, 1006);
    expectDeployStarts({ turnTime: 3600 });
}

get fun `test table#1 get_config returns the lobby address and the table index of the deploy data`() {
    val test = deployTestTable({ tableIndex: 7 });
    val testOrigin = test.getConfig().origin.load();
    expect(testOrigin.lobby == testLobby().address).toBeTrue();
    expect(testOrigin.tableIndex).toEqual(7);
    val game = deployGameTable({ tableIndex: 9 }, TEST_SEED);
    val gameOrigin = game.getConfig().origin.load();
    expect(gameOrigin.lobby == testLobby().address).toBeTrue();
    expect(gameOrigin.tableIndex).toEqual(9);
}

// Deploys `state` with the queue `nextCards` on TestGameTable directly, with no InitTable.
// The deploy must fail with 1004 NotInitialState and change nothing.
fun expectTestStateRejected(state: TableState, nextCards: cell) {
    testing.setRandomSeed(TEST_SEED);
    val root = TableStorage.fromState(state);
    val table = TestGameTable.fromStorage({
        config: root.config,
        ledger: root.ledger,
        game: root.game,
        nextCards: nextCards,
    });
    expectDeployRejected(
        table.deploy(maintainer().address, { value: grams("1") }),
        table.address,
        1004,
    );
}

// Deploys `state` on both builds directly. Both deploys must fail with 1004 and change nothing.
fun expectStateRejected(state: TableState) {
    expectTestStateRejected(state, createEmptyCell());
    val game = GameTable.fromStorage(TableStorage.fromState(state));
    expectDeployRejected(
        game.deploy(maintainer().address, { value: grams("1") }),
        game.address,
        1004,
    );
}

get fun `test table#1 money#1 a direct deploy whose ledger holds a balance fails with 1004 and changes nothing`() {
    var state = TableOptions {}.deployState();
    state.ledger.balances.set(player(1).address, TEST_BLIND);
    state.ledger.acceptedTotal = TEST_BLIND;
    expectStateRejected(state);
    expectDeployStarts({});
}

get fun `test table#1 money#1 a direct deploy with a pot above 0 fails with 1004 and changes nothing`() {
    var state = TableOptions {}.deployState();
    state.ledger.pot = TEST_BLIND;
    state.ledger.acceptedTotal = TEST_BLIND;
    expectStateRejected(state);
    expectDeployStarts({});
}

get fun `test table#1 money#1 a direct deploy with an acceptedTotal above 0 fails with 1004 and changes nothing`() {
    var state = TableOptions {}.deployState();
    state.ledger.acceptedTotal = TEST_BLIND;
    expectStateRejected(state);
    expectDeployStarts({});
}

get fun `test table#1 a direct deploy with a seat in the game state fails with 1004`() {
    var state = TableOptions {}.deployState();
    state
        .game
        .seats
        .set(
            1,
            {
                player: player(1).address,
                paid: false,
                pendingSkip: false,
                timeoutCount: 0,
            },
        );
    state.game.nextSeatKey = 2;
    expectStateRejected(state);
    expectDeployStarts({});
}

get fun `test table#1 a direct TestGameTable deploy with a card in the queue fails with 1004`() {
    expectTestStateRejected(TableOptions {}.deployState(), nextCardsOf([5]));
    expectDeployStarts({});
}

get fun `test table#1 a direct deploy with the initial state starts`() {
    expectDeployStarts({});
    expectDeployStarts({ deckCount: 15, minPlayers: 10, maxSeats: 10, tableIndex: 3 });
}
