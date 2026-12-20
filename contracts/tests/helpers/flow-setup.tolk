import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/seats"
import "@contracts/shoe"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

fun emptyGame(): GameState {
    return {
        seats: createEmptyMap<uint32, Seat>(),
        nextSeatKey: 1,
        cursor: 0,
        roundId: 0,
        turn: null,
        shoe: Shoe.full(1),
    };
}

// Joins the players p1 to pN, in this order. Each Join must succeed.
fun joinPlayers(table: TestGameTable, count: int): SendResultList {
    var result = table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    var i = 2;
    while (i <= count) {
        result = table.sendJoin(player(i).address, { value: MIN_TON_JOIN, bounce: true });
        expect(result).toHaveSuccessfulTx({ to: table.address });
        i += 1;
    }
    return result;
}

// The number of BalanceChanged events with the reason Blind in `result`.
fun blindsIn(result: SendResultList, table: address): int {
    val events = eventsOf<BalanceChanged>(result, table);
    var count = 0;
    var index = 0;
    while (index < events.size()) {
        if (events.get(index).reason == BalanceChangedReason.Blind) {
            count += 1;
        }
        index += 1;
    }
    return count;
}

// The player on turn sends a Pass. The Pass must succeed.
fun passOnTurn(table: TestGameTable): SendResultList {
    val onTurn = table.getRound().turn!.player;
    val result = table.sendPass(onTurn, { value: MIN_TON_PASS, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    return result;
}

// Deposits exactly one blind for each player from p`first` to p`last`. A Join needs one blind
// (table-flow intent 8). The first turn of such a player pays the pot blind, so its balance is
// then 0, less than one blind.
fun depositOneBlind(table: TestGameTable, first: int, last: int) {
    val minter = minterOf(table);
    var i = first;
    while (i <= last) {
        mintTo(minter, player(i).address, TEST_BLIND);
        expect(deposit(table, minter, player(i), TEST_BLIND)).toHaveSuccessfulTx({
            to: table.address,
        });
        i += 1;
    }
}

// The player on turn passes, `count` times. Each Pass must succeed.
fun passRounds(table: TestGameTable, count: int) {
    var i = 0;
    while (i < count) {
        passOnTurn(table);
        i += 1;
    }
}
