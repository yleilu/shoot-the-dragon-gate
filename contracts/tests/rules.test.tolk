import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/table-messages"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/table-setup"

get fun `test round#1 gate ranks that differ by exactly 1 are adjacent`() {
    var rank1 = 0;
    while (rank1 < 13) {
        var rank2 = 0;
        while (rank2 < 13) {
            // Gate cards of different suits: value rank1 and value rank2 + 13.
            val diff = rank1 - rank2;
            val expected = diff == 1 || diff == -1;
            expect(gatesAdjacent(rank1, rank2 + 13)).toEqual(expected);
            rank2 += 1;
        }
        rank1 += 1;
    }
    expect(gatesAdjacent(4, 18)).toBeTrue();
    expect(gatesAdjacent(18, 4)).toBeTrue();
}

get fun `test round#1 the ace and the king are not adjacent`() {
    expect(gatesAdjacent(0, 12)).toBeFalse();
    expect(gatesAdjacent(51, 13)).toBeFalse();
}

get fun `test round#1 each adjacent gate pair ends the round with no move`() {
    val p1 = player(1).address;
    val p2 = player(2).address;
    var rank = 0;
    while (rank <= 11) {
        // A different turn time for each rank gives each table its own address.
        val table = deployTestTable({ minPlayers: 2, turnTime: 60 + rank });
        // p1 gets the ranks `rank` and `rank + 1`. p2 gets the ranks 2 and 9 of suit 2.
        queueCards(table, [rank, rank + 1, 28, 35]);
        table.sendJoin(p1, { value: MIN_TON_JOIN, bounce: true });
        val result = table.sendJoin(p2, { value: MIN_TON_JOIN, bounce: true });
        expect(result).toHaveSuccessfulTx({ to: table.address });
        // Only the two blinds moved.
        expect(table.getBalance(p1)).toEqual(10 * TEST_BLIND - TEST_BLIND);
        expect(table.getBalance(p2)).toEqual(10 * TEST_BLIND - TEST_BLIND);
        expect(table.getLedger().pot).toEqual(2 * TEST_BLIND);
        val ended = expectEvent<RoundEnded>(result, table.address);
        expect(ended.roundId).toEqual(1);
        expect(ended.player == p1).toBeTrue();
        expect(ended.outcome == Outcome.Adjacent).toBeTrue();
        expect(ended.thirdCard == null).toBeTrue();
        expect(ended.choice == null).toBeTrue();
        expect(ended.bet).toEqual(0);
        expect(ended.amount).toEqual(0);
        val round = table.getRound();
        expect(round.roundId).toEqual(2);
        expect(round.turn!.player == p2).toBeTrue();
        expect(round.turn!.gate1).toEqual(28);
        expect(round.turn!.gate2).toEqual(35);
        rank += 1;
    }
}

get fun `test round#1 gates of rank 0 and 12 do not end the round`() {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(table, [0, 12]);
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    val result = table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(eventsOf<RoundEnded>(result, table.address).size()).toEqual(0);
    val round = table.getRound();
    expect(round.roundId).toEqual(1);
    expect(round.turn!.player == player(1).address).toBeTrue();
    expect(round.turn!.gate1).toEqual(0);
    expect(round.turn!.gate2).toEqual(12);
}

// Shoot result. Card values 0 to 12 are suit 0, so a card value equals its rank.

fun expectShoot(
    gate1: int,
    gate2: int,
    third: int,
    choice: Choice?,
    bet: int,
    outcome: Outcome,
    toPot: int,
) {
    val result = shootResult(gate1, gate2, third, choice, bet);
    expect(result.outcome == outcome).toBeTrue();
    expect(result.toPot).toEqual(toPot);
}

get fun `test round#2 a table-driven test checks each gate pair and third rank when the gate ranks differ`() {
    val bet = 7;
    var low = 0;
    while (low < 13) {
        var high = low + 1;
        while (high < 13) {
            var third = 0;
            while (third < 13) {
                var outcome = Outcome.Lose;
                var toPot = bet;
                if (third > low && third < high) {
                    outcome = Outcome.Win;
                    toPot = -bet;
                } else if (third == low || third == high) {
                    outcome = Outcome.Post;
                    toPot = 2 * bet;
                }
                // The gate order and the choice have no effect.
                expectShoot(
                    low,
                    high,
                    third + 13,
                    null,
                    bet,
                    outcome,
                    toPot,
                );
                expectShoot(
                    high + 26,
                    low,
                    third,
                    Choice.High,
                    bet,
                    outcome,
                    toPot,
                );
                expectShoot(
                    low,
                    high + 13,
                    third + 39,
                    Choice.Low,
                    bet,
                    outcome,
                    toPot,
                );
                third += 1;
            }
            high += 1;
        }
        low += 1;
    }
}

get fun `test round#2 gates 3 and 9`() {
    expectShoot(
        3,
        9,
        5,
        null,
        10,
        Outcome.Win,
        -10,
    );
    expectShoot(
        3,
        9,
        0,
        null,
        10,
        Outcome.Lose,
        10,
    );
    expectShoot(
        3,
        9,
        12,
        null,
        10,
        Outcome.Lose,
        10,
    );
    expectShoot(
        3,
        9,
        3,
        null,
        10,
        Outcome.Post,
        20,
    );
    expectShoot(
        3,
        9,
        9,
        null,
        10,
        Outcome.Post,
        20,
    );
}

get fun `test round#3 round#7 a table-driven test checks each equal gate rank, choice and third rank`() {
    val bet = 5;
    var g = 0;
    while (g < 13) {
        var r = 0;
        while (r < 13) {
            if (r == g) {
                expectShoot(
                    g,
                    g + 13,
                    r + 26,
                    Choice.High,
                    bet,
                    Outcome.SameRank,
                    3 * bet,
                );
                expectShoot(
                    g,
                    g + 13,
                    r + 26,
                    Choice.Low,
                    bet,
                    Outcome.SameRank,
                    3 * bet,
                );
            } else {
                val highWins = r > g;
                expectShoot(
                    g,
                    g + 13,
                    r,
                    Choice.High,
                    bet,
                    highWins ? Outcome.Win : Outcome.Lose,
                    highWins ? -bet : bet,
                );
                expectShoot(
                    g,
                    g + 13,
                    r,
                    Choice.Low,
                    bet,
                    highWins ? Outcome.Lose : Outcome.Win,
                    highWins ? bet : -bet,
                );
            }
            r += 1;
        }
        g += 1;
    }
}

get fun `test round#7 equal aces with low and equal kings with high never win`() {
    var r = 0;
    while (r < 13) {
        expect(shootResult(0, 13, r, Choice.Low, 4).toPot > 0).toBeTrue();
        expect(shootResult(12, 25, r, Choice.High, 4).toPot > 0).toBeTrue();
        r += 1;
    }
    expectShoot(
        0,
        13,
        5,
        Choice.Low,
        4,
        Outcome.Lose,
        4,
    );
    expectShoot(
        0,
        13,
        0,
        Choice.Low,
        4,
        Outcome.SameRank,
        12,
    );
    expectShoot(
        12,
        25,
        5,
        Choice.High,
        4,
        Outcome.Lose,
        4,
    );
}

get fun `test round#4 the worst loss factor is 2 for different ranks and 3 for equal ranks`() {
    expect(worstLossFactor(3, 9)).toEqual(2);
    expect(worstLossFactor(9, 3)).toEqual(2);
    expect(worstLossFactor(0, 12)).toEqual(2);
    expect(worstLossFactor(4, 17)).toEqual(3);
    expect(worstLossFactor(0, 26)).toEqual(3);
}
