import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/big_array"
import "@acton/types/message"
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

// The parity test. random() mixes the account address into its seed, and each build runs at its
// own address (contracts/test-table.md, Deploys). So before each step, TestGameTable gets the
// cards that GameTable drew in that step through SetNextCards.

const PARITY_SEED = 42

// The card values that `from` drew in `result`, in the order of the draws: the two gates of each
// RoundStarted event and the third card of each RoundEnded event. Each draw sends one of them.
fun drawsOf(result: SendResultList, from: address): array<int> {
    val started = reflect.serializationPrefixOf<RoundStarted>().0;
    val ended = reflect.serializationPrefixOf<RoundEnded>().0;
    var draws: array<int> = [];
    var txIndex = 0;
    while (txIndex < result.size()) {
        val externals = result.at(txIndex).externals;
        var index = 0;
        while (index < externals.size()) {
            val event = (externals.get(index) as Cell<
                TlbMessage<RemainingBitsAndRefs, TlbExternalOutMessageInfo>,
            >).load();
            val body = event.loadBody();
            if (event.info.src == from && body.preloadUint(32) == started) {
                val round = RoundStarted.fromSlice(body);
                draws.push(round.gate1);
                draws.push(round.gate2);
            } else if (event.info.src == from && body.preloadUint(32) == ended) {
                val round = RoundEnded.fromSlice(body);
                if (round.thirdCard != null) {
                    draws.push(round.thirdCard);
                }
            }
            index += 1;
        }
        txIndex += 1;
    }
    return draws;
}

// The values of all getters except get_table_wallet, which depends on the table address, with
// getBalance for each player of the parity game.
struct ParityView {
    snapshot: TableSnapshot
    balance1: coins
    balance2: coins
    balance3: coins
}

fun GameTable.parityView(self): ParityView {
    var snapshot = self.snapshot();
    snapshot.tableWallet = null;
    return {
        snapshot: snapshot,
        balance1: self.getBalance(player(1).address),
        balance2: self.getBalance(player(2).address),
        balance3: self.getBalance(player(3).address),
    };
}

fun TestGameTable.parityView(self): ParityView {
    var snapshot = self.snapshot();
    snapshot.tableWallet = null;
    return {
        snapshot: snapshot,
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

get fun `test test-table#1 the same game on GameTable and TestGameTable with the cards of GameTable gives the same getters after each step except get_table_wallet`() {
    val game = deployGameTable({}, PARITY_SEED);
    val test = deployTestTable({});
    expect(test.parityView()).toEqual(game.parityView());
    var drawnTotal = 0;
    var step = 0;
    while (step < PARITY_STEPS) {
        val drawn = drawsOf(parityStep(game.address, step), game.address);
        drawnTotal += drawn.size();
        queueCards(test, drawn);
        expect(drawsOf(parityStep(test.address, step), test.address)).toEqual(drawn);
        expect(queueOf(test).hash()).toEqual(createEmptyCell().hash());
        expect(test.parityView()).toEqual(game.parityView());
        step += 1;
    }
    // The game draws gates and a third card, so the comparison covers the draws.
    expect(drawnTotal > 2).toBeTrue();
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
