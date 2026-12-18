// WIP not final: verification, tracked in M1 — probe of the draw source, remove in Task 28
import "source-shoe"

fun queuePick(shoe: Shoe, state: cell?): (int, cell?) {
    if (state == null) {
        return randomPick(shoe, null);
    }
    var queue = state!.beginParse();
    val value = queue.loadUint(8);
    return (value, queue.isEmpty() ? null : queue.toCell());
}
// WIP end: verification
