// One function for each event.
import "table-messages"
import "table-storage"

// The values of the upkeep event and of the upkeep getter.
fun GameState.upkeepState(self): UpkeepState {
    if (self.turn == null) {
        return {
            roundId: self.roundId,
            playerOnTurn: null,
            turnDeadline: 0,
        };
    }
    return {
        roundId: self.roundId,
        playerOnTurn: self.seats.mustGet(self.turn.seatKey).player,
        turnDeadline: self.turn.deadline,
    };
}

fun emitSeatAdded(player: address, seatKey: uint32) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: SeatAdded {
            player: player,
            seatKey: seatKey,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitSeatRemoved(player: address, reason: SeatRemovedReason) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: SeatRemoved {
            player: player,
            reason: reason,
        },
    });
    event.send(SEND_MODE_REGULAR);
}
