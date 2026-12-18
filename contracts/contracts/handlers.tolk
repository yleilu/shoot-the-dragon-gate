// One function for each message, and the dispatch.
import "shoe"
import "table-config"
import "table-messages"
import "table-storage"

fun handleJoin(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    // WIP not final: docs/specs/contracts/table.md Message checks, tracked in M1 — placeholder, the task of this message replaces it
    throw 0xFFFF;
    // WIP end: docs/specs/contracts/table.md Message checks
}

fun handleLeave(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    // WIP not final: docs/specs/contracts/table.md Message checks, tracked in M1 — placeholder, the task of this message replaces it
    throw 0xFFFF;
    // WIP end: docs/specs/contracts/table.md Message checks
}

fun handleShoot(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    // WIP not final: docs/specs/contracts/table.md Message checks, tracked in M1 — placeholder, the task of this message replaces it
    throw 0xFFFF;
    // WIP end: docs/specs/contracts/table.md Message checks
}

fun handlePass(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    // WIP not final: docs/specs/contracts/table.md Message checks, tracked in M1 — placeholder, the task of this message replaces it
    throw 0xFFFF;
    // WIP end: docs/specs/contracts/table.md Message checks
}

fun handleTimeout(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    // WIP not final: docs/specs/contracts/table.md Message checks, tracked in M1 — placeholder, the task of this message replaces it
    throw 0xFFFF;
    // WIP end: docs/specs/contracts/table.md Message checks
}

// Runs the start check, then calls the handler of the message. An unknown opcode throws 0xFFFF.
fun dispatchTableMessage(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    state.config.check(); // also the first message of a deploy, with an empty body
    if (in.body.isEmpty()) {
        return; // a TON top-up for the storage fee
    }
    val msg = lazy TableMessage.fromSlice(in.body);
    match (msg) {
        Join => handleJoin(in, mutate state, mutate sourceState, pick),
        Leave => handleLeave(in, mutate state, mutate sourceState, pick),
        Shoot => handleShoot(in, mutate state, mutate sourceState, pick),
        Pass => handlePass(in, mutate state, mutate sourceState, pick),
        Timeout => handleTimeout(in, mutate state, mutate sourceState, pick),
        else => throw 0xFFFF,
    }
}
