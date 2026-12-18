import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/seats"
import "@contracts/shoe"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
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

get fun `test table-flow#1 a new seat goes to the end of the seat order`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    val c = testing.treasury("c").address;
    var game = emptyGame();
    expect(game.addSeat(a)).toEqual(1);
    expect(game.addSeat(b)).toEqual(2);
    expect(game.addSeat(c)).toEqual(3);
    expect(game.seatCount()).toEqual(3);
    expect(game.paidCount()).toEqual(0);
    expect(game.seatKeyOf(b)! == 2).toBeTrue();
    game.removeSeat(2);
    expect(game.seatKeyOf(b) == null).toBeTrue();
    expect(game.seatCount()).toEqual(2);
    // A removed key is not reused.
    val d = testing.treasury("d").address;
    expect(game.addSeat(d)).toEqual(4);
}

get fun `test table-flow#1 the seat after the cursor wraps to the first seat`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    val c = testing.treasury("c").address;
    var game = emptyGame();
    game.addSeat(a);
    game.addSeat(b);
    game.addSeat(c);
    game.cursor = 0;
    expect(game.seatAfterCursor()! == 1).toBeTrue();
    game.cursor = 3;
    expect(game.seatAfterCursor()! == 1).toBeTrue();
    game.cursor = 2;
    expect(game.seatAfterCursor()! == 3).toBeTrue();
    game.removeSeat(3);
    game.cursor = 3;
    expect(game.seatAfterCursor()! == 1).toBeTrue();
}

get fun `test table-flow#1 a table with no seat has no seat after the cursor`() {
    var game = emptyGame();
    expect(game.seatAfterCursor() == null).toBeTrue();
}

get fun `test table-flow#3 three seats two paid and a pot of two blinds do not end the pot`() {
    val blind = 100;
    expect(potCheckEnds(2 * blind, 3, 2, blind)).toBeFalse();
    expect(potCheckEnds(2 * blind, 3, 3, blind)).toBeTrue();
}

get fun `test table-flow#3 the paid count counts only paid seats`() {
    val a = testing.treasury("a").address;
    val b = testing.treasury("b").address;
    var game = emptyGame();
    game.addSeat(a);
    game.addSeat(b);
    expect(game.paidCount()).toEqual(0);
    val key = game.seatKeyOf(a)!;
    var seat = game.seats.mustGet(key);
    seat.paid = true;
    game.seats.set(key, seat);
    expect(game.paidCount()).toEqual(1);
}

// Deploys the table of the options on both builds. Both deploys must fail with `exitCode`.
fun expectDeployFails(opts: TableOptions, exitCode: int) {
    val test = newTestTable(opts);
    expectDeployRejected(
        test.deploy(maintainer().address, { value: grams("1") }),
        test.address,
        exitCode,
    );
    val game = newGameTable(opts, TEST_SEED);
    expectDeployRejected(
        game.deploy(maintainer().address, { value: grams("1") }),
        game.address,
        exitCode,
    );
}

get fun `test table-flow#7 a direct deploy with a minimum of 1 player fails with 1001`() {
    expectDeployFails({ minPlayers: 1 }, 1001);
    expectDeployFails({ minPlayers: 0 }, 1001);
}

get fun `test table-flow#7 a direct deploy with a maximum of 11 seats fails with 1002`() {
    expectDeployFails({ maxSeats: 11 }, 1002);
    // The minimum check comes before the maximum check.
    expectDeployFails({ minPlayers: 1, maxSeats: 11 }, 1001);
}

get fun `test table-flow#7 a direct deploy with a minimum above the maximum fails with 1003`() {
    expectDeployFails({ minPlayers: 5, maxSeats: 4 }, 1003);
}

get fun `test table-flow#7 a direct deploy with a minimum of 2 and a maximum of 10 starts`() {
    val test = newTestTable({ minPlayers: 2, maxSeats: 10 });
    expect(
        test.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: test.address });
    val game = newGameTable({ minPlayers: 2, maxSeats: 10 }, TEST_SEED);
    expect(
        game.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: game.address });
    // The edges: 2 players at 2 seats, and 10 players at 10 seats.
    val small = newTestTable({ minPlayers: 2, maxSeats: 2 });
    expect(
        small.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: small.address });
    val full = newTestTable({ minPlayers: 10, maxSeats: 10 });
    expect(
        full.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: full.address });
}
