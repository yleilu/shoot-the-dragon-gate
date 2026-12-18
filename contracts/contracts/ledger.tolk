// The ledger moves. Callers check the limits before a move.
import "table-storage"

fun Ledger.balanceOf(self, player: address): coins {
    val found = self.balances.get(player);
    return found.isFound ? found.loadValue() : 0;
}

// Moves coins from the balance of a player to the pot.
fun Ledger.payToPot(mutate self, player: address, amount: coins) {
    val balance = self.balanceOf(player) - amount;
    if (balance == 0) {
        self.balances.delete(player);
    } else {
        self.balances.set(player, balance);
    }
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
