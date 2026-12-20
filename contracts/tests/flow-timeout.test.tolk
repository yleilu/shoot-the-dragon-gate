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

// p1 is on turn with the gates 3 and 9. The queue also holds the gates 28 and 35 of p2.
fun timeoutTable(turnTime: int): TestGameTable {
    val table = deployTestTable({ minPlayers: 2, turnTime: turnTime, tableIndex: turnTime });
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
    expect(ended.hitCard == null).toBeTrue();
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
    val table = deployTestTable({ minPlayers: 2, tableIndex: 65 });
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
    val table = deployTestTable({ minPlayers: 2, tableIndex: 67 });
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
    val table = deployTestTable({ minPlayers: 2, tableIndex: 68 });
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
// The table index differs for each table, so each table has its own address.
fun timeoutActTimeout(act: int, turnTime: int): TestGameTable {
    val table = deployTestTable({ minPlayers: 2, turnTime: turnTime, tableIndex: turnTime });
    // The hit card 11 (rank 11) is outside the gates 41 and 48 (ranks 2 and 9): the Shoot loses.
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
    val table = deployTestTable({ minPlayers: 3, tableIndex: 70 });
    // p2 gets 15 and 22, and the hit card 31 (rank 5) wins.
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
