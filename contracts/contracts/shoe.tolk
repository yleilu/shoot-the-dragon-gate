// The shoe, the reshuffle check, the draw and the random pick function.
import "table-storage"

// (shoe, source state) -> (card value, new source state)
type DrawPick = (Shoe, cell?) -> (int, cell?)

// A shoe with deckCount cards of each value. Valid for a deck count of 1 to 15 (4-bit counts).
fun Shoe.full(deckCount: int): Shoe {
    var counts = 0;
    var value = 0;
    while (value < 52) {
        counts = (counts << 4) | deckCount;
        value += 1;
    }
    return { cardsLeft: deckCount * 52, counts: counts };
}

fun Shoe.countOf(self, value: int): int {
    return (self.counts >> (4 * value)) & 15;
}

// The card value at a position of the shoe. Walks the 52 counts.
fun Shoe.valueAt(self, position: int): int {
    var left = position;
    var value = 0;
    while (value < 51) {
        val count = self.countOf(value);
        if (left < count) {
            return value;
        }
        left -= count;
        value += 1;
    }
    return 51;
}

fun Shoe.needsReshuffle(self, deckCount: int): bool {
    return self.cardsLeft * 2 < deckCount * 52;
}

fun Shoe.takeValue(mutate self, value: int) {
    self.counts -= 1 << (4 * value);
    self.cardsLeft -= 1;
}

fun Shoe.draw(mutate self, mutate sourceState: cell?, pick: DrawPick): int {
    val (value, nextState) = pick(self, sourceState);
    sourceState = nextState;
    self.takeValue(value);
    return value;
}

// Random pick from the cards left in the shoe. Returns the state unchanged.
fun randomPick(shoe: Shoe, state: cell?): (int, cell?) {
    random.initialize();
    return (shoe.valueAt(random.range(shoe.cardsLeft)), state);
}
