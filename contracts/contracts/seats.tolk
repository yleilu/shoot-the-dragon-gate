// The seat order, the pot check and the turn advance. The seat order is the order of the keys
// of `seats`.
import "events"
import "ledger"
import "rules"
import "shoe"
import "table-messages"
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

// The pot check after a round (contracts/table.md, Turn advance). When the check fails, the pot
// ends: each seat gets `paid` false, and the pot amount stays for the new pot.
fun GameState.runPotCheck(mutate self, pot: coins, blind: coins) {
    if (!potCheckEnds(pot, self.seatCount(), self.paidCount(), blind)) {
        return;
    }
    val seats = self.seats;
    var r = seats.findFirst();
    while (r.isFound) {
        var seat = r.loadValue();
        seat.paid = false;
        self.seats.set(r.getKey(), seat);
        r = seats.iterateNext(r);
    }
    emitPotEnded(pot);
}

// The turn advance (contracts/table.md, Turn advance). Sends one UpkeepState event after each
// round that starts and after the step that clears the turn.
// Only an initialized table runs it, so the config is not null.
fun advanceTurn(mutate state: TableState, mutate sourceState: cell?, pick: DrawPick) {
    val config = state.config!;
    var game = state.game;
    while (true) {
        // Step 1.
        if (game.seatCount() < config.minPlayers) {
            // Each caller clears the turn first, so no turn change happens here and no event is sent.
            game.turn = null;
            break;
        }
        // Step 2. The seat count is at least the minimum players, so a seat exists.
        val seatKey = game.seatAfterCursor()!;
        game.cursor = seatKey;
        var seat = game.seats.mustGet(seatKey);
        // Steps 3 and 4. A short turn moves no money, and no pot check follows it.
        if (state.ledger.balanceOf(seat.player) < config.blind) {
            if (seat.pendingSkip) {
                game.removeSeat(seatKey);
                emitSeatRemoved(seat.player, SeatRemovedReason.ShortTurn);
            } else {
                seat.pendingSkip = true;
                game.seats.set(seatKey, seat);
                emitTurnSkipped(seat.player);
            }
            continue;
        }
        // Step 5.
        seat.pendingSkip = false;
        if (!seat.paid) {
            state.ledger.payToPot(seat.player, config.blind);
            seat.paid = true;
            emitBalanceChanged(
                seat.player,
                state.ledger.balanceOf(seat.player),
                BalanceChangedReason.Blind,
            );
            emitPotChanged(state.ledger.pot);
        }
        game.seats.set(seatKey, seat);
        // Step 6.
        if (game.shoe.needsReshuffle(config.deckCount)) {
            game.shoe = Shoe.full(config.deckCount);
        }
        val gate1 = game.shoe.draw(mutate sourceState, pick);
        val gate2 = game.shoe.draw(mutate sourceState, pick);
        game.roundId += 1;
        emitRoundStarted(game.roundId, seat.player, gate1, gate2);
        // Step 7.
        if (gatesAdjacent(gate1, gate2)) {
            game.turn = null;
            emitRoundEnded(game.roundId, seat.player, Outcome.Adjacent);
            game.runPotCheck(state.ledger.pot, config.blind);
            emitUpkeepState(game.upkeepState());
            continue;
        }
        // Step 8.
        game.turn = {
            seatKey: seatKey,
            gate1: gate1,
            gate2: gate2,
            deadline: blockchain.now() + config.turnTime,
        };
        emitUpkeepState(game.upkeepState());
        break;
    }
    state.game = game;
}
