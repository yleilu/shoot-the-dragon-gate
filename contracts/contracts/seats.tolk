// The seat order and the pot check. The seat order is the order of the keys of `seats`.
import "table-storage"

// The key of the seat of a player, found with a scan of the seats. Null when the player has no seat.
fun GameState.seatKeyOf(self, player: address): uint32? {
    var r = self.seats.findFirst();
    while (r.isFound) {
        if (r.loadValue().player == player) {
            return r.getKey();
        }
        r = self.seats.iterateNext(r);
    }
    return null;
}

fun GameState.seatCount(self): int {
    var count = 0;
    var r = self.seats.findFirst();
    while (r.isFound) {
        count += 1;
        r = self.seats.iterateNext(r);
    }
    return count;
}

fun GameState.paidCount(self): int {
    var count = 0;
    var r = self.seats.findFirst();
    while (r.isFound) {
        if (r.loadValue().paid) {
            count += 1;
        }
        r = self.seats.iterateNext(r);
    }
    return count;
}

// Adds a seat at the end of the seat order. Returns the seat key.
fun GameState.addSeat(mutate self, player: address): uint32 {
    val key = self.nextSeatKey;
    self
        .seats
        .set(
            key,
            {
                player: player,
                paid: false,
                pendingSkip: false,
                timeoutCount: 0,
            },
        );
    self.nextSeatKey = key + 1;
    return key;
}

fun GameState.removeSeat(mutate self, seatKey: uint32) {
    self.seats.delete(seatKey);
}

// The first seat key above the cursor, else the first seat key. Null when no seat exists.
fun GameState.seatAfterCursor(self): uint32? {
    val after = self.seats.findKeyGreater(self.cursor);
    if (after.isFound) {
        return after.getKey();
    }
    val first = self.seats.findFirst();
    return first.isFound ? first.getKey() : null;
}

// The pot check. The pot plus the blinds still due is less than seatCount * blind.
fun potCheckEnds(pot: coins, seatCount: int, paidCount: int, blind: coins): bool {
    return pot + (seatCount - paidCount) * blind < seatCount * blind;
}
