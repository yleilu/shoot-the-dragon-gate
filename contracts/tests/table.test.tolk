import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ledger"
import "@contracts/table-storage"

// The sum of all balances. Test helper: the contract keeps no such sum.
fun sumOfBalances(ledger: Ledger, players: array<address>): int {
    var sum = 0;
    var index = 0;
    while (index < players.size()) {
        sum += ledger.balanceOf(players.get(index));
        index += 1;
    }
    return sum;
}

fun emptyLedger(): Ledger {
    return {
        tableWallet: null,
        balances: createEmptyMap<address, coins>(),
        pot: 0,
        acceptedTotal: 0,
        withdrawnTotal: 0,
        nextQueryId: 0,
        withdrawsInFlight: createEmptyMap<uint64, InFlightWithdraw>(),
    };
}

get fun `test table#1 a move to the pot keeps the ledger equation`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    var ledger = emptyLedger();
    ledger.balances.set(a, 300);
    ledger.balances.set(b, 200);
    ledger.acceptedTotal = 500;
    ledger.payToPot(a, 100);
    ledger.payFromPot(b, 50);
    expect(ledger.balanceOf(a)).toEqual(200);
    expect(ledger.balanceOf(b)).toEqual(250);
    expect(ledger.pot).toEqual(50);
    val sum = sumOfBalances(ledger, [a, b]);
    expect(sum + ledger.pot).toEqual(ledger.acceptedTotal - ledger.withdrawnTotal);
}

get fun `test table#1 a balance of 0 has no map entry`() {
    val a = testing.treasury("a").address;
    var ledger = emptyLedger();
    ledger.balances.set(a, 300);
    ledger.acceptedTotal = 300;
    ledger.payToPot(a, 300);
    expect(ledger.balances.exists(a)).toBeFalse();
    expect(ledger.balanceOf(a)).toEqual(0);
    expect(ledger.pot).toEqual(300);
}
