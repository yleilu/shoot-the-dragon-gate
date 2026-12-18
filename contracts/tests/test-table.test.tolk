import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/transaction"
import "@contracts/shoe"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/table-setup"

// The NextCards cell of a list of card values, first card first.
fun nextCardsOf(values: array<int>): cell {
    var bits = beginCell();
    var index = 0;
    while (index < values.size()) {
        bits.storeUint(values.get(index), 6);
        index += 1;
    }
    while (index < MAX_NEXT_CARDS) {
        bits.storeUint(0, 6);
        index += 1;
    }
    return NextCards {
        count: values.size(),
        values: bits.endCell().beginParse() as bits192,
    }.toCell() as cell;
}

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
