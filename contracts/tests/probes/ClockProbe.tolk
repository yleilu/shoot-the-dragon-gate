// WIP not final: verification, tracked in M1 — probe: a message handler sees testing.setNow, remove in Task 28
contract ClockProbe {
    storage: ClockProbeStorage
    incomingMessages: Stamp
}

struct ClockProbeStorage {
    seen: uint32
}

struct (0x00000001) Stamp {}

fun onInternalMessage(in: InMessage) {
    val msg = lazy Stamp.fromSlice(in.body);
    match (msg) {
        Stamp => {
            var st = lazy ClockProbeStorage.fromCell(contract.getData());
            st.seen = blockchain.now();
            contract.setData(st.toCell());
        }
        else => { assert (in.body.isEmpty()) throw 0xFFFF; }
    }
}

get fun seen(): int { return ClockProbeStorage.fromCell(contract.getData()).seen; }
// WIP end: verification
