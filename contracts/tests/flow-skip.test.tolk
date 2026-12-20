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

// The players p1 and p2 have a balance. p3 and p4 deposit one blind (shortTable), so their first
// turn leaves a balance of 0, less than one blind.
const SHORT_TABLE_FUNDED = 2

// 10 rounds of gates that are not adjacent.
fun shortTableCards(): array<int> {
    return [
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
        11,
        16,
        20,
        27,
        30,
        45,
        33,
        38,
        40,
        44,
    ];
}

// A table with p1 to p`players` seated. p3 and later deposit one blind before the Join. Each
// player passes on its first turn, so p3 and later then have a balance of 0 and no pending skip.
// p1 is on turn after it.
fun shortTable(minPlayers: int, players: int): TestGameTable {
    val table = deployTestTable({ minPlayers: minPlayers, fundedPlayers: SHORT_TABLE_FUNDED });
    depositOneBlind(table, SHORT_TABLE_FUNDED + 1, players);
    queueCards(table, shortTableCards());
    joinPlayers(table, players);
    passRounds(table, players);
    var i = SHORT_TABLE_FUNDED + 1;
    while (i <= players) {
        expect(table.getBalance(player(i).address)).toEqual(0);
        i += 1;
    }
    expect(table.getRound().turn!.player == player(1).address).toBeTrue();
    return table;
}

get fun `test table-flow#6 a short turn with no pending skip skips the turn`() {
    val table = shortTable(2, 3);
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
    // p3 paid the pot blind at its first turn. The skip keeps that flag.
    expect(seats.mustGet(3).paid).toBeTrue();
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
    expect(started.roundId).toEqual(6);
    expect(started.player == p1).toBeTrue();
    val round = table.getRound();
    expect(round.turn!.player == p1).toBeTrue();
    expect(round.cursor).toEqual(1);
}

get fun `test table-flow#6 a second short turn in a row removes the seat`() {
    val table = shortTable(2, 3);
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
    expect(round.roundId).toEqual(8);
    expect(round.turn!.player == player(1).address).toBeTrue();
}

get fun `test table-flow#6 one message can skip and remove several players`() {
    val table = shortTable(2, 4);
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
    // p1 gets 2 and 9, and the hit card 15 (rank 2) is a post. Then p2 gets 28 and 35, and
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
    val table = shortTable(3, 3);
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
