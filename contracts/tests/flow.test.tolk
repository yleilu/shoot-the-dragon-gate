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

get fun `test table-flow#2 the first turn charges one blind before the gate cards`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(table, [2, 9]);
    val result = joinPlayers(table, 2);
    val p1 = player(1).address;
    expect(table.getBalance(p1)).toEqual(10 * TEST_BLIND - TEST_BLIND);
    expect(table.getBalance(player(2).address)).toEqual(10 * TEST_BLIND);
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    val seats = table.getSeats();
    expect(seats.mustGet(1).paid).toBeTrue();
    expect(seats.mustGet(2).paid).toBeFalse();
    val turn = table.getRound().turn!;
    expect(turn.gate1).toEqual(2);
    expect(turn.gate2).toEqual(9);
    // The blind moves before the draw of the gate cards.
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<SeatAdded>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
            reflect.serializationPrefixOf<PotChanged>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val balance = expectEvent<BalanceChanged>(result, table.address);
    expect(balance.player == p1).toBeTrue();
    expect(balance.balance).toEqual(10 * TEST_BLIND - TEST_BLIND);
    expect(balance.reason).toEqual(BalanceChangedReason.Blind);
    expect(expectEvent<PotChanged>(result, table.address).pot).toEqual(TEST_BLIND);
    val started = expectEvent<RoundStarted>(result, table.address);
    expect(started.roundId).toEqual(1);
    expect(started.player == p1).toBeTrue();
    expect(started.gate1).toEqual(2);
    expect(started.gate2).toEqual(9);
}

get fun `test round#6 the turn deadline is the block time plus the turn time`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 60 });
    queueCards(table, [2, 9]);
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    val t0 = testing.getNow();
    testing.setNow(t0 + 10);
    expect(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(table.getRound().turn!.deadline).toEqual(t0 + 10 + 60);
    expect(table.getUpkeepState().turnDeadline).toEqual(t0 + 10 + 60);
}

get fun `test table-flow#2 a Pass sends RoundEnded, then UpkeepState, then the blind of the next player`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 153 });
    queueCards(table, [3, 9, 28, 35]);
    joinPlayers(table, 2);
    val result = table.sendPass(player(1).address, { value: MIN_TON_PASS, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    // One UpkeepState after the step that clears the turn, one after the round that starts.
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
            reflect.serializationPrefixOf<PotChanged>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val events = eventsOf<UpkeepState>(result, table.address);
    expect(events.get(0).roundId).toEqual(1);
    expect(events.get(0).playerOnTurn == null).toBeTrue();
    expect(events.get(0).turnDeadline).toEqual(0);
    expect(events.get(1)).toEqual(table.getUpkeepState());
    expect(events.get(1).roundId).toEqual(2);
    expect(events.get(1).playerOnTurn! == player(2).address).toBeTrue();
    // The seat of p1 stays paid for this pot, and p2 now pays.
    val seats = table.getSeats();
    expect(seats.mustGet(1).paid).toBeTrue();
    expect(seats.mustGet(2).paid).toBeTrue();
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

get fun `test table-flow#2 in a pot with 3 players and 5 rounds each player pays the blind one time`() {
    val table = deployTestTable({ minPlayers: 3 });
    // Six rounds of gates with ranks 2 and 9, or 0 and 5. No gate pair is adjacent.
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
            0,
            5,
            13,
            18,
        ],
    );
    var blinds = blindsIn(joinPlayers(table, 3), table.address);
    var round = 1;
    while (round <= 5) {
        blinds += blindsIn(passOnTurn(table), table.address);
        round += 1;
    }
    expect(table.getRound().roundId).toEqual(6);
    expect(blinds).toEqual(3);
    var i = 1;
    while (i <= 3) {
        expect(table.getBalance(player(i).address)).toEqual(10 * TEST_BLIND - TEST_BLIND);
        i += 1;
    }
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
}

get fun `test table-flow#2 a player who joins during a pot pays nothing at Join and pays the blind at the first turn`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
        ],
    );
    joinPlayers(table, 2);
    val p3 = player(3).address;
    val join = table.sendJoin(p3, { value: MIN_TON_JOIN, bounce: true });
    expect(join).toHaveSuccessfulTx({ to: table.address });
    expect(eventsOf<BalanceChanged>(join, table.address).size()).toEqual(0);
    expect(table.getBalance(p3)).toEqual(10 * TEST_BLIND);
    expect(table.getSeats().mustGet(3).paid).toBeFalse();
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    // p1 passes, so p2 pays. p3 still pays nothing.
    passOnTurn(table);
    expect(table.getBalance(p3)).toEqual(10 * TEST_BLIND);
    // p2 passes, so the first turn of p3 starts and p3 pays the blind.
    val result = passOnTurn(table);
    expect(table.getRound().turn!.player == p3).toBeTrue();
    expect(table.getBalance(p3)).toEqual(10 * TEST_BLIND - TEST_BLIND);
    expect(table.getSeats().mustGet(3).paid).toBeTrue();
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
    val blind = expectEvent<BalanceChanged>(result, table.address);
    expect(blind.player == p3).toBeTrue();
    expect(blind.reason).toEqual(BalanceChangedReason.Blind);
}

get fun `test table-flow#3 when the pot check fails a new pot starts and no blind moves at its start`() {
    val table = deployTestTable({ minPlayers: 3 });
    // p1 gets 2 and 9. p2 gets 15 and 22, and the third card 31 (rank 5) wins. Then p3, p1 and
    // p2 get gates that are not adjacent.
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            31,
            28,
            35,
            41,
            48,
            0,
            5,
            13,
            18,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    // p1 and p2 paid, the pot is 2 blinds. The win of p2 takes 150 and leaves 50.
    // 50 + 1 blind still due is less than 3 blinds, so the pot ends.
    val p2 = player(2).address;
    val shot = table.sendShoot(p2, 150, null, { value: MIN_TON_SHOOT, bounce: true });
    expect(shot).toHaveSuccessfulTx({ to: table.address });
    val ended = eventsOf<PotEnded>(shot, table.address);
    expect(ended.size()).toEqual(1);
    expect(ended.get(0).pot).toEqual(50);
    // The new pot moves no blind at its start. Only the turn start of p3 charges p3.
    expect(eventIdsOf(shot, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<BalanceChanged>().0,
            reflect.serializationPrefixOf<PotChanged>().0,
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<PotEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
            reflect.serializationPrefixOf<PotChanged>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    expect(blindsIn(shot, table.address)).toEqual(1);
    // The pot end sets paid to false for each seat. The remaining 50 stays in the new pot.
    var seats = table.getSeats();
    expect(seats.mustGet(1).paid).toBeFalse();
    expect(seats.mustGet(2).paid).toBeFalse();
    expect(seats.mustGet(3).paid).toBeTrue();
    expect(table.getLedger().pot).toEqual(50 + TEST_BLIND);
    expect(table.getBalance(player(1).address)).toEqual(9 * TEST_BLIND);
    expect(table.getBalance(p2)).toEqual(9 * TEST_BLIND + 150);
    expect(table.getBalance(player(3).address)).toEqual(9 * TEST_BLIND);
    // Each player pays one blind at the first turn in the new pot, and no second blind.
    expect(blindsIn(passOnTurn(table), table.address)).toEqual(1);
    expect(table.getBalance(player(1).address)).toEqual(8 * TEST_BLIND);
    expect(blindsIn(passOnTurn(table), table.address)).toEqual(1);
    expect(table.getBalance(p2)).toEqual(8 * TEST_BLIND + 150);
    expect(blindsIn(passOnTurn(table), table.address)).toEqual(0);
    expect(table.getBalance(player(3).address)).toEqual(9 * TEST_BLIND);
    expect(table.getLedger().pot).toEqual(50 + 3 * TEST_BLIND);
    seats = table.getSeats();
    expect(seats.mustGet(1).paid).toBeTrue();
    expect(seats.mustGet(2).paid).toBeTrue();
    expect(seats.mustGet(3).paid).toBeTrue();
}

// The negative of the test above: the pot plus the blinds still due equals the seats × blind.
get fun `test table-flow#3 on the contract three seats two paid and a pot of two blinds do not end the pot`() {
    val table = deployTestTable({ minPlayers: 3 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    // p1 and p2 paid, the pot is 2 blinds. The Pass of p2 runs the pot check.
    val result = passOnTurn(table);
    expect(eventsOf<PotEnded>(result, table.address).size()).toEqual(0);
    val seats = table.getSeats();
    expect(seats.mustGet(1).paid).toBeTrue();
    expect(seats.mustGet(2).paid).toBeTrue();
    expect(seats.mustGet(3).paid).toBeTrue();
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
}

// The player on turn sends a Leave. The Leave must succeed.
fun leaveOnTurn(table: TestGameTable): SendResultList {
    val onTurn = table.getRound().turn!.player;
    val result = table.sendLeave(onTurn, { value: MIN_TON_LEAVE, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    return result;
}

get fun `test table-flow#4 a Leave from the player on turn moves no money and removes the seat`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(table, [2, 9]);
    joinPlayers(table, 2);
    val p1 = player(1).address;
    val before = table.snapshot();
    val result = leaveOnTurn(table);
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
    val seats = table.getSeats();
    expect(seats).toHaveLength(1);
    expect(seats.mustGet(2).player == player(2).address).toBeTrue();
    // The end of the turn sends one UpkeepState with no player on turn.
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val ended = expectEvent<RoundEnded>(result, table.address);
    expect(ended.roundId).toEqual(1);
    expect(ended.player == p1).toBeTrue();
    expect(ended.outcome).toEqual(Outcome.Leave);
    expect(ended.bet).toEqual(0);
    expect(ended.amount).toEqual(0);
    val removed = expectEvent<SeatRemoved>(result, table.address);
    expect(removed.player == p1).toBeTrue();
    expect(removed.reason).toEqual(SeatRemovedReason.Leave);
    val upkeep = expectEvent<UpkeepState>(result, table.address);
    expect(upkeep).toEqual(table.getUpkeepState());
    expect(upkeep.playerOnTurn == null).toBeTrue();
    expect(table.getRound().turn == null).toBeTrue();
}

get fun `test table-flow#4 after a Leave from the player on turn the turn moves one time to the next player`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    expect(table.getRound().turn!.player == player(2).address).toBeTrue();
    // The cursor names the seat of p2, and that seat goes. The turn moves to the next seat key.
    val result = leaveOnTurn(table);
    val round = table.getRound();
    expect(round.roundId).toEqual(3);
    expect(round.turn!.player == player(3).address).toBeTrue();
    expect(round.cursor).toEqual(3);
    expect(eventsOf<RoundStarted>(result, table.address).size()).toEqual(1);
    expect(table.getSeats()).toHaveLength(2);
}

get fun `test table-flow#4 a Leave from the last player in the seat order wraps the turn to the first player`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    passOnTurn(table);
    expect(table.getRound().turn!.player == player(3).address).toBeTrue();
    // The cursor names seat key 3, the last key. No key is above it, so the turn wraps.
    leaveOnTurn(table);
    val round = table.getRound();
    expect(round.roundId).toEqual(4);
    expect(round.turn!.player == player(1).address).toBeTrue();
    expect(round.cursor).toEqual(1);
}

get fun `test table-flow#4 in a pot with 3 paid players a Leave on turn keeps the pot and the next player pays no second blind`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    passOnTurn(table);
    // Each of the 3 players paid the pot blind. p3 is on turn.
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
    val p3 = player(3).address;
    val result = leaveOnTurn(table);
    expect(table.getBalance(p3)).toEqual(9 * TEST_BLIND);
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
    expect(eventsOf<PotEnded>(result, table.address).size()).toEqual(0);
    expect(blindsIn(result, table.address)).toEqual(0);
    expect(table.getBalance(player(1).address)).toEqual(9 * TEST_BLIND);
    val seats = table.getSeats();
    expect(seats).toHaveLength(2);
    expect(seats.mustGet(1).paid).toBeTrue();
    expect(seats.mustGet(2).paid).toBeTrue();
    expect(table.getRound().turn!.player == player(1).address).toBeTrue();
}

get fun `test table-flow#4 after the turn time expires a Leave from the player on turn succeeds`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 60 });
    queueCards(
        table,
        [2, 9, 15, 22],
    );
    joinPlayers(table, 3);
    val p1 = player(1).address;
    val deadline = table.getRound().turn!.deadline;
    testing.setNow(deadline);
    // Positive: the turn time expired, so a Pass from p1 fails.
    val before = table.snapshot();
    expect(table.sendPass(p1, { value: MIN_TON_PASS, bounce: true })).toHaveFailedTx({
        to: table.address,
        exitCode: 1302,
    });
    expect(table.snapshot()).toEqual(before);
    val result = leaveOnTurn(table);
    expect(table.getBalance(p1)).toEqual(9 * TEST_BLIND);
    expect(table.getSeats()).toHaveLength(2);
    expect(expectEvent<RoundEnded>(result, table.address).outcome).toEqual(Outcome.Leave);
    val turn = table.getRound().turn!;
    expect(turn.player == player(2).address).toBeTrue();
    expect(turn.deadline).toEqual(deadline + 60);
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

get fun `test table-flow#5 after the last player leaves the pot stays, and a new player plays with it`() {
    val table = deployTestTable({ minPlayers: 2 });
    // p1 gets 2 and 9. Later p3 gets 15 and 22, and the third card 31 (rank 5) wins.
    queueCards(
        table,
        [2, 9, 15, 22, 31],
    );
    joinPlayers(table, 2);
    leaveOnTurn(table);
    expect(
        table.sendLeave(player(2).address, { value: MIN_TON_LEAVE, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(table.getSeats()).toHaveLength(0);
    expect(table.getRound().turn == null).toBeTrue();
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    // p3 and p4 join. The turn of p3 starts, and p3 pays the blind into the same pot.
    val p3 = player(3).address;
    expect(table.sendJoin(p3, { value: MIN_TON_JOIN, bounce: true })).toHaveSuccessfulTx({
        to: table.address,
    });
    expect(
        table.sendJoin(player(4).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(table.getRound().turn!.player == p3).toBeTrue();
    expect(table.getLedger().pot).toEqual(2 * TEST_BLIND);
    // A bet of the whole pot wins the blind that p1 left in it. The turn advance after the Shoot
    // draws random cards, so the test reads the result event, not the balance after the message.
    val shot = table.sendShoot(p3, 2 * TEST_BLIND, null, { value: MIN_TON_SHOOT, bounce: true });
    expect(shot).toHaveSuccessfulTx({ to: table.address });
    val ended = expectEvent<RoundEnded>(shot, table.address);
    expect(ended.outcome).toEqual(Outcome.Win);
    expect(ended.amount).toEqual(2 * TEST_BLIND);
    val paid = eventsOf<BalanceChanged>(shot, table.address).get(0);
    expect(paid.player == p3).toBeTrue();
    expect(paid.reason).toEqual(BalanceChangedReason.Result);
    expect(paid.balance).toEqual(9 * TEST_BLIND + 2 * TEST_BLIND);
}

// The players p1 and p2 have a balance. p3 and p4 have a balance of 0, less than one blind.
const SHORT_TABLE_FUNDED = 2

get fun `test table-flow#6 a short turn with no pending skip skips the turn`() {
    val table = deployTestTable({ minPlayers: 2, fundedPlayers: SHORT_TABLE_FUNDED });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    val p1 = player(1).address;
    val p3 = player(3).address;
    val before = table.snapshot();
    // The Pass of p2 ends the turn. The turn of p3 starts with a balance of 0, so the table skips it.
    val result = passOnTurn(table);
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
    expect(table.getBalance(p3)).toEqual(0);
    val seats = table.getSeats();
    expect(seats).toHaveLength(3);
    expect(seats.mustGet(3).player == p3).toBeTrue();
    expect(seats.mustGet(3).pendingSkip).toBeTrue();
    expect(seats.mustGet(3).paid).toBeFalse();
    // No blind and no gate cards for p3. The only round that starts is the round of p1.
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<TurnSkipped>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    expect(expectEvent<TurnSkipped>(result, table.address).player == p3).toBeTrue();
    val started = expectEvent<RoundStarted>(result, table.address);
    expect(started.roundId).toEqual(3);
    expect(started.player == p1).toBeTrue();
    val round = table.getRound();
    expect(round.turn!.player == p1).toBeTrue();
    expect(round.cursor).toEqual(1);
}

get fun `test table-flow#6 a second short turn in a row removes the seat`() {
    val table = deployTestTable({ minPlayers: 2, fundedPlayers: SHORT_TABLE_FUNDED });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
            0,
            5,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    passOnTurn(table); // the first short turn of p3: a skip
    passOnTurn(table);
    val p3 = player(3).address;
    val before = table.snapshot();
    // The next turn of p3 starts with a balance of 0 and a pending skip.
    val result = passOnTurn(table);
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
    val seats = table.getSeats();
    expect(seats).toHaveLength(2);
    expect(seats.exists(3)).toBeFalse();
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val removed = expectEvent<SeatRemoved>(result, table.address);
    expect(removed.player == p3).toBeTrue();
    expect(removed.reason).toEqual(SeatRemovedReason.ShortTurn);
    val round = table.getRound();
    expect(round.roundId).toEqual(5);
    expect(round.turn!.player == player(1).address).toBeTrue();
}

get fun `test table-flow#6 one message can skip and remove several players`() {
    val table = deployTestTable({ minPlayers: 2, fundedPlayers: SHORT_TABLE_FUNDED });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
            0,
            5,
        ],
    );
    joinPlayers(table, 4);
    passOnTurn(table);
    val p3 = player(3).address;
    val p4 = player(4).address;
    val before = table.snapshot();
    // One Pass of p2 skips p3 and p4, then the turn of p1 starts.
    val skips = passOnTurn(table);
    expect(eventIdsOf(skips, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<TurnSkipped>().0,
            reflect.serializationPrefixOf<TurnSkipped>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val skipped = eventsOf<TurnSkipped>(skips, table.address);
    expect(skipped.get(0).player == p3).toBeTrue();
    expect(skipped.get(1).player == p4).toBeTrue();
    var seats = table.getSeats();
    expect(seats).toHaveLength(4);
    expect(seats.mustGet(3).pendingSkip).toBeTrue();
    expect(seats.mustGet(4).pendingSkip).toBeTrue();
    expect(table.getRound().turn!.player == player(1).address).toBeTrue();
    passOnTurn(table);
    // One Pass of p2 removes the seats of p3 and p4, then the turn of p1 starts.
    val removals = passOnTurn(table);
    expect(eventIdsOf(removals, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val removed = eventsOf<SeatRemoved>(removals, table.address);
    expect(removed.get(0).player == p3).toBeTrue();
    expect(removed.get(0).reason).toEqual(SeatRemovedReason.ShortTurn);
    expect(removed.get(1).player == p4).toBeTrue();
    expect(removed.get(1).reason).toEqual(SeatRemovedReason.ShortTurn);
    seats = table.getSeats();
    expect(seats).toHaveLength(2);
    expect(table.getRound().turn!.player == player(1).address).toBeTrue();
    // No money moved in the skips and the removals.
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
}

get fun `test table-flow#6 a loss that leaves a balance of exactly 0 gives a short turn at the next turn start`() {
    val table = deployTestTable({
        minPlayers: 2,
        fundedPlayers: SHORT_TABLE_FUNDED,
        balance: 3 * TEST_BLIND,
    });
    // p1 gets 2 and 9, and the third card 15 (rank 2) is a post. Then p2 gets 28 and 35, and
    // p2 again gets 41 and 48.
    queueCards(
        table,
        [
            2,
            9,
            15,
            28,
            35,
            41,
            48,
        ],
    );
    joinPlayers(table, 2);
    val p1 = player(1).address;
    val p2 = player(2).address;
    // After the blind, p1 has 2 blinds. The post takes 2 × the bet of one blind.
    val shot = table.sendShoot(p1, TEST_BLIND, null, { value: MIN_TON_SHOOT, bounce: true });
    expect(shot).toHaveSuccessfulTx({ to: table.address });
    expect(expectEvent<RoundEnded>(shot, table.address).outcome).toEqual(Outcome.Post);
    expect(table.getBalance(p1)).toEqual(0);
    expect(table.getBalances().exists(p1)).toBeFalse();
    expect(table.getRound().turn!.player == p2).toBeTrue();
    // The Pass of p2 ends the turn. The next turn of p1 starts with a balance of 0.
    val result = passOnTurn(table);
    expect(expectEvent<TurnSkipped>(result, table.address).player == p1).toBeTrue();
    expect(table.getSeats().mustGet(1).pendingSkip).toBeTrue();
    expect(table.getRound().turn!.player == p2).toBeTrue();
}

get fun `test table-flow#6 a short-turn removal that drops the seats below the minimum stops the turns`() {
    val table = deployTestTable({ minPlayers: 3, fundedPlayers: SHORT_TABLE_FUNDED });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    passOnTurn(table); // the first short turn of p3: a skip
    passOnTurn(table);
    val roundId = table.getRound().roundId;
    // The removal of p3 leaves 2 seats, below the minimum of 3. No turn starts.
    val result = passOnTurn(table);
    expect(table.getSeats()).toHaveLength(2);
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
        ],
    );
    val round = table.getRound();
    expect(round.turn == null).toBeTrue();
    expect(round.roundId).toEqual(roundId);
    expect(table.getUpkeepState().playerOnTurn == null).toBeTrue();
}

// p1 is on turn with the gates 3 and 9. The queue also holds the gates 28 and 35 of p2.
fun timeoutTable(turnTime: int): TestGameTable {
    val table = deployTestTable({ minPlayers: 2, turnTime: turnTime });
    queueCards(
        table,
        [3, 9, 28, 35],
    );
    joinPlayers(table, 2);
    return table;
}

fun sendTimeoutFrom(table: TestGameTable, from: address, roundId: int): SendResultList {
    return table.sendTimeout(from, roundId, { value: MIN_TON_TIMEOUT, bounce: true });
}

// The Timeout fails with `exitCode`, and no getter value changes.
fun expectTimeoutRejected(table: TestGameTable, from: address, roundId: int, exitCode: int) {
    val before = table.snapshot();
    expect(sendTimeoutFrom(table, from, roundId)).toHaveFailedTx({
        to: table.address,
        exitCode: exitCode,
    });
    expect(table.snapshot()).toEqual(before);
}

// The maintainer sends a Timeout for the current round. The Timeout must succeed.
fun timeoutOnTurn(table: TestGameTable): SendResultList {
    val result = sendTimeoutFrom(table, maintainer().address, table.getUpkeepState().roundId);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    return result;
}

get fun `test round#6 a Timeout one second before the deadline fails with 1303 and changes nothing`() {
    val table = timeoutTable(60);
    val upkeep = table.getUpkeepState();
    testing.setNow(upkeep.turnDeadline - 1);
    expectTimeoutRejected(table, maintainer().address, upkeep.roundId, 1303);
    // Positive: at the deadline, the same Timeout succeeds.
    testing.setNow(upkeep.turnDeadline);
    timeoutOnTurn(table);
}

get fun `test round#6 a Timeout at the deadline succeeds and moves no money`() {
    val table = timeoutTable(61);
    val p1 = player(1).address;
    val p2 = player(2).address;
    val upkeep = table.getUpkeepState();
    val p1Balance = table.getBalance(p1);
    val p2Balance = table.getBalance(p2);
    val pot = table.getLedger().pot;
    testing.setNow(upkeep.turnDeadline);
    val result = timeoutOnTurn(table);
    // No money moves for p1. Only the blind of p2 moves at the start of the turn of p2.
    expect(table.getBalance(p1)).toEqual(p1Balance);
    expect(table.getBalance(p2)).toEqual(p2Balance - TEST_BLIND);
    expect(table.getLedger().pot).toEqual(pot + TEST_BLIND);
    val seats = table.getSeats();
    expect(seats).toHaveLength(2);
    expect(seats.mustGet(1).player == p1).toBeTrue();
    expect(seats.mustGet(1).timeoutCount).toEqual(1);
    // One UpkeepState after the step that clears the turn, one after the round that starts.
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
            reflect.serializationPrefixOf<PotChanged>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    val ended = expectEvent<RoundEnded>(result, table.address);
    expect(ended.roundId).toEqual(upkeep.roundId);
    expect(ended.player == p1).toBeTrue();
    expect(ended.outcome == Outcome.Timeout).toBeTrue();
    expect(ended.thirdCard == null).toBeTrue();
    expect(ended.bet).toEqual(0);
    expect(ended.amount).toEqual(0);
    val events = eventsOf<UpkeepState>(result, table.address);
    expect(events.get(0).roundId).toEqual(upkeep.roundId);
    expect(events.get(0).playerOnTurn == null).toBeTrue();
    expect(events.get(0).turnDeadline).toEqual(0);
    expect(events.get(1)).toEqual(table.getUpkeepState());
    val after = table.getUpkeepState();
    expect(after.roundId).toEqual(upkeep.roundId + 1);
    expect(after.playerOnTurn! == p2).toBeTrue();
    expect(after.turnDeadline).toEqual(upkeep.turnDeadline + 61);
}

get fun `test round#6 a Timeout from a sender that is not the maintainer fails with 1305`() {
    val table = timeoutTable(62);
    val upkeep = table.getUpkeepState();
    // Before the deadline, and after it. The player on turn and a different player both fail.
    expectTimeoutRejected(table, player(2).address, upkeep.roundId, 1305);
    testing.setNow(upkeep.turnDeadline);
    expectTimeoutRejected(table, player(2).address, upkeep.roundId, 1305);
    expectTimeoutRejected(table, player(1).address, upkeep.roundId, 1305);
    // Positive: the maintainer passes the same check.
    timeoutOnTurn(table);
}

get fun `test round#6 a Timeout with a round id that is not the current one fails with 1304`() {
    val table = timeoutTable(63);
    val upkeep = table.getUpkeepState();
    testing.setNow(upkeep.turnDeadline);
    expectTimeoutRejected(table, maintainer().address, upkeep.roundId - 1, 1304);
    expectTimeoutRejected(table, maintainer().address, upkeep.roundId + 1, 1304);
    // Positive: the current round id passes the same check.
    timeoutOnTurn(table);
}

get fun `test round#6 a second Timeout with the same round id fails and changes nothing`() {
    val table = timeoutTable(64);
    val upkeep = table.getUpkeepState();
    testing.setNow(upkeep.turnDeadline);
    timeoutOnTurn(table);
    // A second copy of the same Timeout, also after the deadline of the next turn.
    expectTimeoutRejected(table, maintainer().address, upkeep.roundId, 1304);
    testing.setNow(table.getUpkeepState().turnDeadline);
    expectTimeoutRejected(table, maintainer().address, upkeep.roundId, 1304);
    // Positive: a Timeout with the new round id ends the turn of p2.
    timeoutOnTurn(table);
    expect(table.getSeats().mustGet(2).timeoutCount).toEqual(1);
}

get fun `test round#6 a Timeout when no turn waits fails with 1304`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 65 });
    queueCards(
        table,
        [3, 9, 28, 35],
    );
    joinPlayers(table, 1);
    // No turn waits, and the round id is 0. The Timeout with round id 0 fails.
    expect(table.getRound().turn == null).toBeTrue();
    expectTimeoutRejected(table, maintainer().address, 0, 1304);
    // Positive: when a turn waits, a Timeout for it succeeds at its deadline.
    expect(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    testing.setNow(table.getUpkeepState().turnDeadline);
    timeoutOnTurn(table);
}

get fun `test round#6 after the deadline a Shoot and a Pass from the player on turn fail with 1302`() {
    val table = timeoutTable(66);
    val p1 = player(1).address;
    testing.setNow(table.getUpkeepState().turnDeadline);
    val before = table.snapshot();
    expect(
        table.sendShoot(p1, TEST_BLIND, null, { value: MIN_TON_SHOOT, bounce: true }),
    ).toHaveFailedTx({ to: table.address, exitCode: 1302 });
    expect(table.snapshot()).toEqual(before);
    expect(table.sendPass(p1, { value: MIN_TON_PASS, bounce: true })).toHaveFailedTx({
        to: table.address,
        exitCode: 1302,
    });
    expect(table.snapshot()).toEqual(before);
    // Positive: the maintainer ends the turn, and p2 passes before its own deadline.
    timeoutOnTurn(table);
    passOnTurn(table);
}

// The block time moves to the turn deadline, and the maintainer sends a Timeout for the current
// round. The Timeout must succeed.
fun timeoutAtDeadline(table: TestGameTable): SendResultList {
    testing.setNow(table.getUpkeepState().turnDeadline);
    return timeoutOnTurn(table);
}

get fun `test round#6 a second Timeout in a row removes the seat and moves no money`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 67 });
    queueCards(
        table,
        [
            3,
            9,
            28,
            35,
            41,
            48,
            0,
            5,
            13,
            18,
        ],
    );
    joinPlayers(table, 3);
    val p1 = player(1).address;
    timeoutAtDeadline(table);
    passOnTurn(table);
    passOnTurn(table);
    expect(table.getRound().turn!.player == p1).toBeTrue();
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(1);
    // Each seat paid in this pot, so the turn start of p2 moves no blind.
    val before = table.snapshot();
    val result = timeoutAtDeadline(table);
    expect(table.getLedger()).toEqual(before.ledger);
    expect(table.getBalances()).toEqual(before.balances);
    val seats = table.getSeats();
    expect(seats).toHaveLength(2);
    expect(seats.exists(1)).toBeFalse();
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<RoundEnded>().0,
            reflect.serializationPrefixOf<SeatRemoved>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
            reflect.serializationPrefixOf<RoundStarted>().0,
            reflect.serializationPrefixOf<UpkeepState>().0,
        ],
    );
    expect(expectEvent<RoundEnded>(result, table.address).outcome).toEqual(Outcome.Timeout);
    val removed = expectEvent<SeatRemoved>(result, table.address);
    expect(removed.player == p1).toBeTrue();
    expect(removed.reason).toEqual(SeatRemovedReason.Timeout);
    // The turn moves one time, to p2, the player after p1 in the seat order.
    val round = table.getRound();
    expect(round.roundId).toEqual(5);
    expect(round.turn!.player == player(2).address).toBeTrue();
    expect(round.cursor).toEqual(2);
}

get fun `test round#6 a second Timeout of the last player in the seat order wraps the turn`() {
    val table = deployTestTable({ minPlayers: 2, turnTime: 68 });
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            28,
            35,
            41,
            48,
            0,
            5,
            13,
            18,
            26,
            31,
        ],
    );
    joinPlayers(table, 3);
    passOnTurn(table);
    passOnTurn(table);
    timeoutAtDeadline(table);
    passOnTurn(table);
    passOnTurn(table);
    expect(table.getRound().turn!.player == player(3).address).toBeTrue();
    // The cursor names seat key 3, the last key. The seat goes, and the turn wraps to p1.
    val result = timeoutAtDeadline(table);
    expect(expectEvent<SeatRemoved>(result, table.address).player == player(3).address).toBeTrue();
    expect(table.getSeats().exists(3)).toBeFalse();
    val round = table.getRound();
    expect(round.roundId).toEqual(7);
    expect(round.turn!.player == player(1).address).toBeTrue();
    expect(round.cursor).toEqual(1);
}

// p1 gets a Timeout, a Shoot or a Pass (`act`) in a later turn, then a Timeout. p2 passes between.
// The turn time differs for each table, so each table has its own address.
fun timeoutActTimeout(act: int, turnTime: int): TestGameTable {
    val table = deployTestTable({ minPlayers: 2, turnTime: turnTime });
    // The third card 11 (rank 11) is outside the gates 41 and 48 (ranks 2 and 9): the Shoot loses.
    if (act == 0) {
        queueCards(
            table,
            [
                3,
                9,
                28,
                35,
                41,
                48,
                0,
                5,
                13,
                18,
                26,
                31,
            ],
        );
    } else {
        queueCards(
            table,
            [
                3,
                9,
                28,
                35,
                41,
                48,
                11,
                0,
                5,
                13,
                18,
                26,
                31,
            ],
        );
    }
    joinPlayers(table, 2);
    val p1 = player(1).address;
    timeoutAtDeadline(table);
    passOnTurn(table);
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(1);
    if (act == 0) {
        passOnTurn(table);
    } else {
        expect(
            table.sendShoot(p1, TEST_BLIND, null, { value: MIN_TON_SHOOT, bounce: true }),
        ).toHaveSuccessfulTx({ to: table.address });
    }
    // The valid Pass or Shoot sets the timeout count to 0.
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(0);
    passOnTurn(table);
    expect(table.getRound().turn!.player == p1).toBeTrue();
    val result = timeoutAtDeadline(table);
    expect(eventsOf<SeatRemoved>(result, table.address).size()).toEqual(0);
    return table;
}

get fun `test round#6 a Shoot or a Pass between two Timeouts keeps the seat`() {
    var table = timeoutActTimeout(0, 69);
    expect(table.getSeats()).toHaveLength(2);
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(1);
    table = timeoutActTimeout(1, 71);
    expect(table.getSeats()).toHaveLength(2);
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(1);
}

get fun `test round#6 the timeout count stays when a pot ends`() {
    val table = deployTestTable({ minPlayers: 3, turnTime: 70 });
    // p2 gets 15 and 22, and the third card 31 (rank 5) wins.
    queueCards(
        table,
        [
            2,
            9,
            15,
            22,
            31,
            28,
            35,
            41,
            48,
            0,
            5,
        ],
    );
    joinPlayers(table, 3);
    val p1 = player(1).address;
    timeoutAtDeadline(table);
    // p1 and p2 paid, the pot is 2 blinds. The win of p2 takes 150, and the pot ends.
    val shot = table.sendShoot(
        player(2).address,
        150,
        null,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(shot).toHaveSuccessfulTx({ to: table.address });
    expect(eventsOf<PotEnded>(shot, table.address).size()).toEqual(1);
    expect(table.getSeats().mustGet(1).timeoutCount).toEqual(1);
    passOnTurn(table);
    // The next Timeout of p1 is the second in a row, so the seat goes.
    expect(table.getRound().turn!.player == p1).toBeTrue();
    val result = timeoutAtDeadline(table);
    val removed = expectEvent<SeatRemoved>(result, table.address);
    expect(removed.player == p1).toBeTrue();
    expect(removed.reason).toEqual(SeatRemovedReason.Timeout);
    expect(table.getSeats().exists(1)).toBeFalse();
}
