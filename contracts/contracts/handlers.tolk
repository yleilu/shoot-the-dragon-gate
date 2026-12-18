// One function for each message, and the dispatch.
import "events"
import "fees"
import "seats"
import "shoe"
import "table-config"
import "table-errors"
import "table-messages"
import "table-storage"

// Checks in the order of table.md, Message checks. A Join seats only the sender.
fun handleJoin(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (state.game.seatKeyOf(in.senderAddress) == null) throw TableError.AlreadySeated as int;
    assert (state.game.seatCount() < state.config.maxSeats) throw TableError.TableFull as int;
    requireTon(in, MIN_TON_JOIN);
    val seatKey = state.game.addSeat(in.senderAddress);
    emitSeatAdded(in.senderAddress, seatKey);
    // WIP not final: docs/specs/contracts/table.md Message checks, Join effect, tracked in M1 — a Join starts no turn when the seats reach the minimum players, Task 14 adds the turn start
    // WIP end: docs/specs/contracts/table.md Message checks, Join effect
    returnExcess(in.senderAddress, in.valueCoins);
}

// Checks in the order of table.md, Message checks.
fun handleLeave(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    val seatKey = state.game.seatKeyOf(in.senderAddress);
    assert (seatKey != null) throw TableError.NotSeated as int;
    requireTon(in, MIN_TON_LEAVE);
    // WIP not final: docs/specs/contracts/table.md Message checks, Leave effect, tracked in M1 — every Leave removes the seat only, Task 21 adds the end of the turn, the pot check and the turn advance for the player on turn
    state.game.removeSeat(seatKey!);
    emitSeatRemoved(in.senderAddress, SeatRemovedReason.Leave);
    // WIP end: docs/specs/contracts/table.md Message checks, Leave effect
    returnExcess(in.senderAddress, in.valueCoins);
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
