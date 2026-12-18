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
import "@tests/helpers/table-setup"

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
