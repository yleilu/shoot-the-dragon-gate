// WIP not final: verification, tracked in M1 — probe of the draw source, remove in Task 28
import "source-shoe"
import "source-queue"

contract SourceProbe {
    storage: SourceProbeStorage
    incomingMessages: Noop
}

struct SourceProbeStorage { dummy: uint8 }

struct (0x00000002) Noop {}

fun onInternalMessage(in: InMessage) {}

get fun queuedFirst(): int {
    var queue: cell? = beginCell().storeUint(7, 8).storeUint(9, 8).endCell();
    return drawWith(Shoe { size: 52 }, mutate queue, queuePick);
}

get fun queueEmptiedAfterPick(): int {
    var queue: cell? = beginCell().storeUint(7, 8).endCell();
    drawWith(Shoe { size: 52 }, mutate queue, queuePick);
    return queue == null ? -1 : 0;
}

get fun randomValue(): int {
    var queue: cell? = null;
    return drawWith(Shoe { size: 52 }, mutate queue, randomPick);
}
// WIP end: verification
