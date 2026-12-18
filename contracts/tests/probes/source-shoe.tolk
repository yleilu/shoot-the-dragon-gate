// WIP not final: verification, tracked in M1 — probe of the draw source, remove in Task 28
struct Shoe { size: uint16 }

// (shoe, source state) -> (card value, new source state)
type DrawPick = (Shoe, cell?) -> (int, cell?)

fun randomPick(shoe: Shoe, state: cell?): (int, cell?) {
    random.initialize();
    return (random.range(52), state);
}

fun drawWith(shoe: Shoe, mutate state: cell?, pick: DrawPick): int {
    val (value, next) = pick(shoe, state);
    state = next;
    return value;
}
// WIP end: verification
