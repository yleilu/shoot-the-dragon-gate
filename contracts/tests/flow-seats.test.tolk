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
import "@tests/helpers/flow-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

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

get fun `test table-flow#1 a Join from A seats A`() {
    val table = deployTestTable({ minPlayers: 3 });
    val a = player(1).address;
    val result = table.sendJoin(a, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val seats = table.getSeats();
    expect(seats).toHaveLength(1);
    expect(seats.mustGet(1).player == a).toBeTrue();
    val event = expectEvent<SeatAdded>(result, table.address);
    expect(event.player == a).toBeTrue();
    expect(event.seatKey).toEqual(1);
}

get fun `test table-flow#1 a Join seats only the sender, whatever the body holds`() {
    val table = deployTestTable({ minPlayers: 3 });
    val a = player(1).address;
    val b = player(2).address;
    val body = beginCell().storeUint(0x885377e9, 32).storeAddress(b).endCell();
    val result = table.sendAny(a, body, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val seats = table.getSeats();
    expect(seats).toHaveLength(1);
    expect(seats.mustGet(1).player == a).toBeTrue();
}

get fun `test table-flow#1 a Join from a seated player fails with 1200 and changes nothing`() {
    val table = deployTestTable({ minPlayers: 3 });
    val a = player(1).address;
    expect(table.sendJoin(a, { value: MIN_TON_JOIN, bounce: true })).toHaveSuccessfulTx({
        to: table.address,
    });
    val before = table.snapshot();
    val result = table.sendJoin(a, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1200 });
    expect(table.snapshot()).toEqual(before);
}

get fun `test table-flow#7 a Join when the seats equal the maximum fails with 1202 and changes nothing`() {
    val table = deployTestTable({ minPlayers: 2, maxSeats: 3 });
    var i = 1;
    while (i <= 3) {
        expect(
            table.sendJoin(player(i).address, { value: MIN_TON_JOIN, bounce: true }),
        ).toHaveSuccessfulTx({ to: table.address });
        i += 1;
    }
    val before = table.snapshot();
    val result = table.sendJoin(player(4).address, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1202 });
    expect(table.snapshot()).toEqual(before);
}

// p1 has one blind less 1 unit, p2 has exactly one blind, p3 has no ledger entry.
fun belowBlindTable(): TestGameTable {
    return deployTestTable({
        minPlayers: 3,
        fundedPlayers: 2,
        balance: TEST_BLIND - 1,
        richPlayer: 2,
        richBalance: TEST_BLIND,
    });
}

get fun `test table-flow#8 table#1 a Join with one blind less 1 unit fails with 1203 and changes nothing`() {
    val table = belowBlindTable();
    val a = player(1).address;
    expect(table.getBalance(a)).toEqual(TEST_BLIND - 1);
    val before = table.snapshot();
    val result = table.sendJoin(a, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1203 });
    expect(table.snapshot()).toEqual(before);
    expect(table.getSeats()).toHaveLength(0);
    expect(eventsOf<SeatAdded>(result, table.address).size()).toEqual(0);
}

get fun `test table-flow#8 table#1 a Join with exactly one blind seats the player`() {
    val table = belowBlindTable();
    val b = player(2).address;
    val result = table.sendJoin(b, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(table.getSeats().mustGet(1).player == b).toBeTrue();
    expect(expectEvent<SeatAdded>(result, table.address).player == b).toBeTrue();
}

get fun `test table-flow#8 table#1 a Join with no ledger entry fails with 1203, and a deposit of one blind lets it seat`() {
    val table = belowBlindTable();
    val c = player(3);
    expect(table.getBalance(c.address)).toEqual(0);
    val before = table.snapshot();
    val refused = table.sendJoin(c.address, { value: MIN_TON_JOIN, bounce: true });
    expect(refused).toHaveFailedTx({ to: table.address, exitCode: 1203 });
    expect(table.snapshot()).toEqual(before);
    val minter = minterOf(table);
    mintTo(minter, c.address, TEST_BLIND);
    expect(deposit(table, minter, c, TEST_BLIND)).toHaveSuccessfulTx({ to: table.address });
    val seated = table.sendJoin(c.address, { value: MIN_TON_JOIN, bounce: true });
    expect(seated).toHaveSuccessfulTx({ to: table.address });
    expect(table.getSeats().mustGet(1).player == c.address).toBeTrue();
}

get fun `test table-flow#8 the balance check comes after TableFull and before NotEnoughTon`() {
    val full = deployTestTable({ minPlayers: 2, maxSeats: 2, fundedPlayers: 2 });
    joinPlayers(full, 2);
    expect(
        full.sendJoin(player(3).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveFailedTx({ to: full.address, exitCode: 1202 });
    val table = belowBlindTable();
    expect(
        table.sendJoin(player(1).address, { value: MIN_TON_JOIN - 1, bounce: true }),
    ).toHaveFailedTx({ to: table.address, exitCode: 1203 });
    // The positive side: a player with one blind and too little TON fails with 1100.
    expect(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN - 1, bounce: true }),
    ).toHaveFailedTx({ to: table.address, exitCode: 1100 });
}

get fun `test table-flow#1 a Leave from A removes the seat of A`() {
    val table = deployTestTable({ minPlayers: 3 });
    val a = player(1).address;
    val b = player(2).address;
    table.sendJoin(a, { value: MIN_TON_JOIN, bounce: true });
    table.sendJoin(b, { value: MIN_TON_JOIN, bounce: true });
    val before = table.snapshot();
    val result = table.sendLeave(a, { value: MIN_TON_LEAVE, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    val seats = table.getSeats();
    expect(seats).toHaveLength(1);
    expect(seats.mustGet(2).player == b).toBeTrue();
    // No money moves: the ledger and the balances stay as before.
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
    val event = expectEvent<SeatRemoved>(result, table.address);
    expect(event.player == a).toBeTrue();
    expect(event.reason).toEqual(SeatRemovedReason.Leave);
}

get fun `test table-flow#1 a Leave from a player with no seat fails with 1201 and changes nothing`() {
    val table = deployTestTable({ minPlayers: 3 });
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    val before = table.snapshot();
    val result = table.sendLeave(player(2).address, { value: MIN_TON_LEAVE, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1201 });
    expect(table.snapshot()).toEqual(before);
}

// The SetNextCards path of TestGameTable runs the start check first, as each handler does.
get fun `test table-flow#7 a SetNextCards to a table with a minimum of 1 player fails with 1001`() {
    val table = newTestTable({ minPlayers: 1 });
    table.deploy(maintainer().address, { value: grams("1") });
    val body = SetNextCards {
        cards: NextCards {
            count: 0,
            values: beginCell().storeUint(0, 192).endCell().beginParse() as bits192,
        }.toCell(),
    }.toCell();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1001 });
    // Positive: the same message to a table with a good config passes the start check.
    val good = deployTestTable({});
    expect(
        good.sendAny(player(1).address, body, { value: grams("1"), bounce: true }),
    ).toHaveSuccessfulTx({ to: good.address });
}

// The bounce handler runs the start check first, as each handler does.
get fun `test table-flow#7 a bounce to a table with a minimum of 1 player fails with 1001`() {
    val table = newTestTable({ minPlayers: 1 });
    table.deploy(maintainer().address, { value: grams("1") });
    val body = bouncedBodyOf(beginCell().storeUint(0, 32).endCell());
    val result = deliverBounce(table, player(1).address, body);
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1001 });
    // Positive: the same bounce to a table with a good config passes the start check.
    val good = deployTestTable({});
    expect(deliverBounce(good, player(1).address, body)).toHaveSuccessfulTx({ to: good.address });
}

get fun `test table-flow#7 no turn starts below the minimum players`() {
    val table = deployTestTable({ minPlayers: 3 });
    joinPlayers(table, 2);
    val round = table.getRound();
    expect(round.turn == null).toBeTrue();
    expect(round.roundId).toEqual(0);
    expect(table.getLedger().pot).toEqual(0);
}

get fun `test table-flow#7 a Join that reaches the minimum starts the turn of the first player`() {
    val table = deployTestTable({ minPlayers: 3 });
    queueCards(table, [2, 9]);
    joinPlayers(table, 3);
    val round = table.getRound();
    expect(round.roundId).toEqual(1);
    expect(round.turn != null).toBeTrue();
    expect(round.turn!.seatKey).toEqual(1);
    expect(round.turn!.player == player(1).address).toBeTrue();
    expect(round.cursor).toEqual(1);
    val upkeep = table.getUpkeepState();
    expect(upkeep.roundId).toEqual(1);
    expect(upkeep.playerOnTurn! == player(1).address).toBeTrue();
    expect(upkeep.turnDeadline).toEqual(round.turn!.deadline);
}

get fun `test table-flow#7 a Leave that drops the seats below the minimum stops the turns`() {
    val table = deployTestTable({ minPlayers: 3 });
    queueCards(table, [2, 9]);
    joinPlayers(table, 3);
    val p1 = player(1).address;
    // p3 is not on turn. The turn of p1 stays.
    expect(
        table.sendLeave(player(3).address, { value: MIN_TON_LEAVE, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    var round = table.getRound();
    expect(round.roundId).toEqual(1);
    expect(round.turn!.player == p1).toBeTrue();
    val pot = table.getLedger().pot;
    expect(pot).toEqual(TEST_BLIND);
    // After the Pass of p1, 2 seats are below the minimum of 3, so no turn starts.
    val result = passOnTurn(table);
    round = table.getRound();
    expect(round.turn == null).toBeTrue();
    expect(round.roundId).toEqual(1);
    expect(table.getLedger().pot).toEqual(pot);
    expect(eventsOf<RoundStarted>(result, table.address).size()).toEqual(0);
}
