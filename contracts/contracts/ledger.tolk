// The ledger moves. Callers check the limits before a move.
import "table-storage"

// The bounce window of a withdraw in flight, in seconds (contracts/jetton.md, Failed withdraw).
const WITHDRAW_BOUNCE_WINDOW = 86400

fun Ledger.balanceOf(self, player: address): coins {
    val found = self.balances.get(player);
    return found.isFound ? found.loadValue() : 0;
}

// Stores the balance of a player. A balance of 0 gets no map entry.
fun Ledger.setBalance(mutate self, player: address, balance: coins) {
    if (balance == 0) {
        self.balances.delete(player);
    } else {
        self.balances.set(player, balance);
    }
}

// Moves coins from the balance of a player to the pot.
fun Ledger.payToPot(mutate self, player: address, amount: coins) {
    self.setBalance(player, self.balanceOf(player) - amount);
    self.pot += amount;
}

// Moves coins from the pot to the balance of a player.
fun Ledger.payFromPot(mutate self, player: address, amount: coins) {
    self.pot -= amount;
    self.balances.set(player, self.balanceOf(player) + amount);
}

// Adds an accepted deposit to the balance of a player and to acceptedTotal. A balance of 0
// gets no map entry.
fun Ledger.credit(mutate self, player: address, amount: coins) {
    val balance = self.balanceOf(player) + amount;
    if (balance > 0) {
        self.balances.set(player, balance);
    }
    self.acceptedTotal += amount;
}

// Steps 1 to 3 of contracts/jetton.md, Withdraw transfer: removes `amount` from the balance of
// `player`, adds it to withdrawnTotal and stores a withdraw in flight. Returns its query id.
fun Ledger.startWithdraw(mutate self, player: address, amount: coins, now: int): uint64 {
    self.setBalance(player, self.balanceOf(player) - amount);
    self.withdrawnTotal += amount;
    val queryId = self.nextQueryId;
    self.nextQueryId += 1;
    val record: InFlightWithdraw = {
        player: player,
        amount: amount,
        sentAt: now,
    };
    self.withdrawsInFlight.set(queryId, record);
    return queryId;
}

// Removes up to 4 withdraws in flight older than the bounce window, the oldest first
// (contracts/jetton.md, Failed withdraw). The query ids increase, so the smallest key is the
// oldest record. The totals stay: the amounts left the table.
fun Ledger.dropStaleWithdraws(mutate self, now: int) {
    repeat (4) {
        val oldest = self.withdrawsInFlight.findFirst();
        if (!oldest.isFound || now - oldest.loadValue().sentAt <= WITHDRAW_BOUNCE_WINDOW) {
            return;
        }
        self.withdrawsInFlight.delete(oldest.getKey());
    }
}

// Step 4 of contracts/jetton.md, Failed withdraw: removes the withdraw in flight of `queryId`,
// adds its amount back to the balance of its player and removes it from withdrawnTotal. Returns
// the record, or null when no record exists. Throws nothing.
fun Ledger.returnWithdraw(mutate self, queryId: uint64): InFlightWithdraw? {
    val found = self.withdrawsInFlight.get(queryId);
    if (!found.isFound) {
        return null;
    }
    val record = found.loadValue();
    self.withdrawsInFlight.delete(queryId);
    self.setBalance(record.player, self.balanceOf(record.player) + record.amount);
    self.withdrawnTotal -= record.amount;
    return record;
}
