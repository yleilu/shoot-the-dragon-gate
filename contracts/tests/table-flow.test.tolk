import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/seats"
import "@contracts/shoe"
import "@contracts/table-storage"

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
