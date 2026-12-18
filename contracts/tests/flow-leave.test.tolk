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
