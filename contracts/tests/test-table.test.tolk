import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/shoe"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

fun setNextCardsBody(values: array<int>): cell {
    return SetNextCards { cards: nextCardsOf(values) as Cell<NextCards> }.toCell();
}

// The nextCards reference of the stored root cell. Test helper: the table has no queue getter.
fun queueOf(table: TestGameTable): cell {
    val account = testing.getAccountState(table.address)!;
    val state = account.storage.state;
    assert (state is TlbAccountStateActive) throw 999;
    return TestTableStorage.fromCell(state.stateInit.data!).nextCards;
}

fun sendCards(table: TestGameTable, values: array<int>): SendResultList {
    return table.sendAny(
        player(1).address,
        setNextCardsBody(values),
        { value: grams("1"), bounce: true },
    );
}

// Expects that SetNextCards with `values` fails with `exitCode`. The getters and the queue
// keep their values.
fun expectCardsRejected(table: TestGameTable, values: array<int>, exitCode: int) {
    val before = table.snapshot();
    val queueBefore = queueOf(table).hash();
    expect(sendCards(table, values)).toHaveFailedTx({ to: table.address, exitCode: exitCode });
    expect(table.snapshot()).toEqual(before);
    expect(queueOf(table).hash()).toEqual(queueBefore);
}

get fun `test test-table#1 a SetNextCards message to GameTable fails with 0xFFFF and changes nothing`() {
    val table = deployGameTable({}, TEST_SEED);
    val before = table.snapshot();
    val body = setNextCardsBody([4, 9, 6]);
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 0xFFFF });
    expect(table.snapshot()).toEqual(before);
}

// The values 0 to 31: 32 cards, each value one time.
fun thirtyTwoCards(): array<int> {
    var values: array<int> = [];
    while (values.size() < 32) {
        values.push(values.size());
    }
    return values;
}

get fun `test test-table#2 SetNextCards with 33 cards fails with 1700 and changes nothing`() {
    val table = deployTestTable({});
    // The count 33 with 32 values in the bits: the count alone breaks the limit.
    val values = (nextCardsOf(thirtyTwoCards()) as Cell<NextCards>).load().values;
    val body = SetNextCards {
        cards: NextCards {
            count: 33,
            values: values,
        }.toCell(),
    }.toCell();
    val before = table.snapshot();
    val queueBefore = queueOf(table).hash();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1700 });
    expect(table.snapshot()).toEqual(before);
    expect(queueOf(table).hash()).toEqual(queueBefore);
    // Positive: 32 cards are accepted.
    expect(sendCards(table, thirtyTwoCards())).toHaveSuccessfulTx({ to: table.address });
}

get fun `test test-table#2 SetNextCards with a card value of 52 fails with 1701 and changes nothing`() {
    val table = deployTestTable({});
    expectCardsRejected(table, [4, 52], 1701);
    // Positive: the highest card value 51 is accepted.
    expect(sendCards(table, [4, 51])).toHaveSuccessfulTx({ to: table.address });
}

get fun `test test-table#2 SetNextCards with a card that the shoe does not hold fails with 1702`() {
    val one = deployTestTable({ deckCount: 1 });
    expectCardsRejected(one, [4, 4], 1702);
    val two = deployTestTable({ deckCount: 2 });
    expect(sendCards(two, [4, 4])).toHaveSuccessfulTx({ to: two.address });
    expect(queueOf(two).hash()).toEqual(nextCardsOf([4, 4]).hash());
}

get fun `test test-table#2 SetNextCards with an empty list succeeds`() {
    val table = deployTestTable({});
    expect(sendCards(table, [4, 9, 6])).toHaveSuccessfulTx({ to: table.address });
    expect(queueOf(table).hash()).toEqual(nextCardsOf([4, 9, 6]).hash());
    expect(sendCards(table, [])).toHaveSuccessfulTx({ to: table.address });
    expect(queueOf(table).hash()).toEqual(createEmptyCell().hash());
}

get fun `test test-table#2 queuePick takes the first card and removes it from the queue`() {
    val shoe = Shoe.full(1);
    val (first, rest) = queuePick(shoe, nextCardsOf([4, 9]));
    expect(first).toEqual(4);
    expect(rest!.hash()).toEqual(nextCardsOf([9]).hash());
    val (second, empty) = queuePick(shoe, rest);
    expect(second).toEqual(9);
    expect(empty!.hash()).toEqual(createEmptyCell().hash());
}

get fun `test test-table#2 queuePick with an empty queue gives the randomPick card`() {
    val shoe = Shoe.full(1);
    testing.setRandomSeed(TEST_SEED);
    val (expected, _) = randomPick(shoe, null);
    testing.setRandomSeed(TEST_SEED);
    val (value, state) = queuePick(shoe, createEmptyCell());
    expect(value).toEqual(expected);
    expect(state!.hash()).toEqual(createEmptyCell().hash());
}

get fun `test test-table#2 after SetNextCards 4 9 6 the round draws 4 and 9 as gates and 6 as the third card`() {
    val table = deployTestTable({});
    queueCards(table, [4, 9, 6]);
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    val join = table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    val started = expectEvent<RoundStarted>(join, table.address);
    expect(started.roundId).toEqual(1);
    expect(started.gate1).toEqual(4);
    expect(started.gate2).toEqual(9);
    val result = table.sendShoot(
        player(1).address,
        TEST_BLIND,
        null,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val ended = eventsOf<RoundEnded>(result, table.address).get(0);
    expect(ended.roundId).toEqual(1);
    expect(ended.thirdCard!).toEqual(6);
}

get fun `test test-table#2 a draw from the queue lowers cardsLeft by 1`() {
    val table = deployTestTable({});
    // The gates of p1, the third card, the gates of p2: five draws from the queue.
    queueCards(
        table,
        [4, 9, 6, 28, 35],
    );
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    expect(table.getShoe().cardsLeft).toEqual(52 - 2);
    expect(
        table.sendShoot(
            player(1).address,
            TEST_BLIND,
            null,
            { value: MIN_TON_SHOOT, bounce: true },
        ),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(table.getShoe().cardsLeft).toEqual(52 - 5);
    expect(queueOf(table).hash()).toEqual(createEmptyCell().hash());
}

// The parity tests. A draw with random() reads the random seed of the transaction. TON makes
// that seed from the block seed and the address of the account, and random.initialize() adds the
// logical time of the transaction. GameTable and TestGameTable have different code, so they
// have different addresses. So both games run at one address and from one world state: the
// GameTable game runs first, then the test loads the saved world, puts the TestGameTable code
// and data into the same account and runs the same game.

const PARITY_SEED = 42

// Saves the world state to `path` (build/ is ignored by git).
fun saveWorld(path: string) {
    expect(testing.saveSnapshot(path)).toBeTrue();
}

// Loads the world state of `path`. Then puts the code and the data of `twin` into the account at
// `at`, with no transaction, and returns the TestGameTable at `at`.
fun loadWorldWithTwinAt(path: string, at: address, twin: TestGameTable): TestGameTable {
    expect(testing.loadSnapshot(path)).toBeTrue();
    var shard = testing.getShardAccount(at)!;
    var account = shard.account.load();
    assert (account is TlbAccountInfo) throw 999;
    account.storage.state = TlbAccountStateActive {
        stateInit: {
            fixedPrefixLength: null,
            special: null,
            code: twin.stateInit!.code,
            data: twin.stateInit!.data,
            library: null,
        },
    };
    shard.account = (account as TlbAccount).toCell();
    testing.setShardAccount(at, shard);
    return TestGameTable.fromAddress(at);
}

// The values of all getters, with getBalance for each player of the parity game.
struct ParityView {
    snapshot: TableSnapshot
    balance1: coins
    balance2: coins
    balance3: coins
}

fun GameTable.parityView(self): ParityView {
    return {
        snapshot: self.snapshot(),
        balance1: self.getBalance(player(1).address),
        balance2: self.getBalance(player(2).address),
        balance3: self.getBalance(player(3).address),
    };
}

fun TestGameTable.parityView(self): ParityView {
    return {
        snapshot: self.snapshot(),
        balance1: self.getBalance(player(1).address),
        balance2: self.getBalance(player(2).address),
        balance3: self.getBalance(player(3).address),
    };
}

// Step `step` of the parity game on the table at `at`: Join of p1, p2 and p3, Pass and Shoot
// of the player on turn, Leave of p1. Expects a successful transaction.
fun parityStep(at: address, step: int): SendResultList {
    val onTurn = step == 3 || step == 4 ? GameTable.fromAddress(at).getRound().turn!.player : null;
    var from = player(1).address;
    var body: cell = Join {}.toCell();
    var value = MIN_TON_JOIN;
    if (step < 3) {
        from = player(step + 1).address;
    } else if (step == 3) {
        from = onTurn!;
        body = Pass {}.toCell();
        value = MIN_TON_PASS;
    } else if (step == 4) {
        from = onTurn!;
        body = Shoot {
            bet: TEST_BLIND,
            choice: Choice.High,
        }.toCell();
        value = MIN_TON_SHOOT;
    } else {
        body = Leave {}.toCell();
        value = MIN_TON_LEAVE;
    }
    val message = createMessage({ bounce: true, value: value, dest: at, body: body });
    val result = net.send(from, message);
    expect(result).toHaveSuccessfulTx({ to: at });
    return result;
}

const PARITY_STEPS = 6

get fun `test test-table#1 the same game on GameTable and TestGameTable with an empty queue and the same seed gives the same getters after each step`() {
    val path = "build/parity-test-table-1.json";
    val game = deployGameTable({}, PARITY_SEED);
    val deployed = storedRoot(game);
    saveWorld(path);
    testing.setRandomSeed(PARITY_SEED);
    var views: array<ParityView> = [game.parityView()];
    var step = 0;
    while (step < PARITY_STEPS) {
        parityStep(game.address, step);
        views.push(game.parityView());
        step += 1;
    }
    val test = loadWorldWithTwinAt(
        path,
        game.address,
        twinAfterDeploy(game, deployed, createEmptyCell()),
    );
    // queueOf reads the account data, not a getter. An empty queue shows the data swap took effect:
    // code and data change in one stateInit assignment.
    expect(queueOf(test).hash()).toEqual(createEmptyCell().hash());
    testing.setRandomSeed(PARITY_SEED);
    expect(test.parityView()).toEqual(views.get(0));
    step = 0;
    while (step < PARITY_STEPS) {
        parityStep(test.address, step);
        expect(test.parityView()).toEqual(views.get(step + 1));
        step += 1;
    }
}

// The stored root cell of `game`. Read it right after the deploy: it holds the deposits of the
// funded players and the table wallet.
fun storedRoot(game: GameTable): cell {
    val account = testing.getAccountState(game.address)!;
    val state = account.storage.state;
    assert (state is TlbAccountStateActive) throw 999;
    return state.stateInit.data!;
}

// The TestGameTable twin of `game` after the deploy: the stored root `deployed` of `game`, and
// `nextCards` as the next-card queue.
fun twinAfterDeploy(game: GameTable, deployed: cell, nextCards: cell): TestGameTable {
    val root = TableStorage.fromCell(deployed);
    return TestGameTable.fromStorage({
        config: root.config,
        ledger: root.ledger,
        game: root.game,
        nextCards: nextCards,
    });
}

get fun `test test-table#2 after the queue is empty the next draw equals the GameTable draw for the same seed and shoe`() {
    val path = "build/parity-test-table-2.json";
    val game = deployGameTable({}, PARITY_SEED);
    val deployed = storedRoot(game);
    saveWorld(path);
    testing.setRandomSeed(PARITY_SEED);
    // The Joins of p1 and p2 start round 1. The queue of TestGameTable gets the cards that
    // GameTable draws in them, so both shoes hold the same cards before the Pass.
    var drawn = gatesOf(parityStep(game.address, 0), game.address);
    appendAll(mutate drawn, gatesOf(parityStep(game.address, 1), game.address));
    expect(game.getShoe().cardsLeft).toEqual(52 - drawn.size());
    val gameView = game.parityView();
    val gamePass = gatesOf(parityStep(game.address, 3), game.address);
    expect(gamePass.size() > 0).toBeTrue();
    val test = loadWorldWithTwinAt(
        path,
        game.address,
        twinAfterDeploy(game, deployed, nextCardsOf(drawn)),
    );
    testing.setRandomSeed(PARITY_SEED);
    parityStep(test.address, 0);
    parityStep(test.address, 1);
    expect(queueOf(test).hash()).toEqual(createEmptyCell().hash());
    expect(test.parityView()).toEqual(gameView);
    expect(gatesOf(parityStep(test.address, 3), test.address)).toEqual(gamePass);
}

get fun `test test-table#3 the factory deploys the initial state and the balances come from accepted deposits`() {
    val table = deployTestTable({ fundedPlayers: 2 });
    val funded = 2 * 10 * TEST_BLIND;
    expect(table.getLedger().acceptedTotal).toEqual(funded);
    expect(minterOf(table).address).toEqual(jettonMinter().address);
    expect(jettonBalanceOf(table.address)).toEqual(funded);
    expect(table.getBalance(player(1).address)).toEqual(10 * TEST_BLIND);
    expect(table.getBalance(player(2).address)).toEqual(10 * TEST_BLIND);
    expectLedgerBalanced(table);
}
