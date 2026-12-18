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
