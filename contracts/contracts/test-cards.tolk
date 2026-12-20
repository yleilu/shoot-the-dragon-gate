// The test-only parts of TestGameTable. Only TestGameTable.tolk imports this file.
import "@stdlib/reflection"
import "fees"
import "handlers"
import "shoe"
import "table-config"
import "table-messages"
import "table-storage"

// The error codes of TestGameTable (contracts/test-table.md, SetNextCards).
enum TestTableError {
    QueueTooLong = 1700
    CardValue = 1701
    NotInShoe = 1702
}

// worst path 42713 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1
const GAS_SET_NEXT_CARDS: int = 43000

// The minimum TON of SetNextCards, with the method of fees.tolk.
fun minTonSetNextCards(): coins {
    return withSafetyFactor(gasFee(GAS_SET_NEXT_CARDS));
}

const MAX_NEXT_CARDS = 32

// The next-card queue: up to 32 card values of 6 bits, first card first.
struct NextCards {
    count: uint8
    values: bits192
}

// Replaces the next-card queue. An empty list clears it.
struct (0x2c5f763e) SetNextCards {
    cards: Cell<NextCards>
}

type TestTableMessage = TableMessage | SetNextCards

// The root cell of TestGameTable: the fields of TableStorage and the next-card queue. An empty
// cell is an empty queue.
struct TestTableStorage {
    origin: TableOrigin
    config: Cell<TableConfig>?
    ledger: Cell<Ledger>
    game: Cell<GameState>
    nextCards: cell
}

// The root cell of `state` with the next-card queue `nextCards`.
fun TestTableStorage.fromState(state: TableState, nextCards: cell): TestTableStorage {
    val root = TableStorage.fromState(state);
    return {
        origin: root.origin,
        config: root.config,
        ledger: root.ledger,
        game: root.game,
        nextCards: nextCards,
    };
}

// The deploy data of TestGameTable: the initial state and an empty queue (contracts/test-table.md,
// Deploys).
fun testTableInitialRoot(origin: TableOrigin): cell {
    return TestTableStorage.fromState(TableState.initial(origin), createEmptyCell()).toCell();
}

// The 32 card values of the queue as one integer, first card in the highest 6 bits.
fun NextCards.packedValues(self): int {
    return (self.values as slice).preloadUint(192);
}

// Takes the first card of the queue, and returns the queue less that card. An empty queue (an
// empty cell or null) gives the card of randomPick. The last card leaves an empty cell.
fun queuePick(shoe: Shoe, state: cell?): (int, cell?) {
    if (state == null || state.beginParse().isEmpty()) {
        return randomPick(shoe, state);
    }
    val queue = NextCards.fromCell(state);
    val packed = queue.packedValues();
    val first = packed >> (6 * (MAX_NEXT_CARDS - 1));
    if (queue.count <= 1) {
        return (first, createEmptyCell());
    }
    val rest = (packed << 6) & ((1 << (6 * MAX_NEXT_CARDS)) - 1);
    val next: NextCards = {
        count: queue.count - 1,
        values: beginCell().storeUint(rest, 6 * MAX_NEXT_CARDS).endCell().beginParse() as bits192,
    };
    return (first, next.toCell());
}

// Checks in the order of test-table.md, SetNextCards: the address check, NotInitialized, 1700,
// 1701, 1702, then the TON. Then replaces the queue. An empty list stores an empty cell.
fun handleSetNextCards(
    in: TableInMessage,
    state: TableState,
    mutate nextCards: cell?,
    initialRoot: InitialRoot,
) {
    checkInitialAddress(state.origin, initialRoot);
    requireInitialized(state);
    val msg = SetNextCards.fromSlice(in.body);
    val queue = msg.cards.load();
    assert (queue.count <= MAX_NEXT_CARDS) throw TestTableError.QueueTooLong as int;
    val packed = queue.packedValues();
    var index = 0;
    while (index < queue.count) {
        val value = (packed >> (6 * (MAX_NEXT_CARDS - 1 - index))) & 63;
        assert (value <= 51) throw TestTableError.CardValue as int;
        index += 1;
    }
    // Each value of the list must not occur more times than the shoe holds it.
    var shoe = state.game.shoe;
    index = 0;
    while (index < queue.count) {
        val value = (packed >> (6 * (MAX_NEXT_CARDS - 1 - index))) & 63;
        assert (shoe.countOf(value) > 0) throw TestTableError.NotInShoe as int;
        shoe.takeValue(value);
        index += 1;
    }
    requireTon(in, minTonSetNextCards());
    nextCards = queue.count == 0 ? createEmptyCell() : msg.cards as cell;
    returnExcess(in.senderAddress, in.valueCoins);
}

// Handles SetNextCards here. Each other message goes to the shared dispatch with queuePick, the
// queue as the source state and `initialRoot`.
fun dispatchTestTableMessage(
    in: TableInMessage,
    mutate state: TableState,
    mutate nextCards: cell?,
    initialRoot: InitialRoot,
) {
    val (opcode, opcodeBits) = reflect.serializationPrefixOf<SetNextCards>();
    val body = in.body;
    if (body.remainingBitsCount() >= opcodeBits && body.preloadUint(opcodeBits) == opcode) {
        handleSetNextCards(in, state, mutate nextCards, initialRoot);
        return;
    }
    dispatchTableMessage(in, mutate state, mutate nextCards, queuePick, initialRoot);
}
