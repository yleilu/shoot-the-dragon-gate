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

// A Shoot on the table. p1 is on turn with the gates `gate1` and `gate2`. The queue then holds
// `third` and the gates 28 and 35 (ranks 2 and 9) of p2. The bet is one blind, which is the pot.
// The options set the address: two tables with the same options are the same table.
fun shootOnGates(
    opts: TableOptions,
    gate1: int,
    gate2: int,
    third: int,
    choice: Choice? = null,
): (TestGameTable, SendResultList) {
    val table = deployTestTable(opts);
    queueCards(
        table,
        [gate1, gate2, third, 28, 35],
    );
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    val result = table.sendShoot(
        player(1).address,
        TEST_BLIND,
        choice,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(result).toHaveSuccessfulTx({ to: table.address });
    return (table, result);
}

// Expects the result of the Shoot of p1 in round 1: the balance of p1, the pot after the blind
// of p2, the RoundEnded event, and p2 on turn in round 2.
fun expectShotEnded(
    table: TestGameTable,
    result: SendResultList,
    third: int,
    outcome: Outcome,
    amount: int,
    p1Balance: int,
    pot: int,
) {
    val p1 = player(1).address;
    expect(table.getBalance(p1)).toEqual(p1Balance);
    expect(table.getLedger().pot).toEqual(pot);
    val ended = expectEvent<RoundEnded>(result, table.address);
    expect(ended.roundId).toEqual(1);
    expect(ended.player == p1).toBeTrue();
    expect(ended.outcome == outcome).toBeTrue();
    expect(ended.thirdCard!).toEqual(third);
    expect(ended.bet).toEqual(TEST_BLIND);
    expect(ended.amount).toEqual(amount);
    val round = table.getRound();
    expect(round.roundId).toEqual(2);
    expect(round.turn!.player == player(2).address).toBeTrue();
    expect(round.turn!.gate1).toEqual(28);
    expect(round.turn!.gate2).toEqual(35);
}

// p1 pays the blind (pot 100), shoots one blind, then p2 pays the blind.
get fun `test round#2 gates 3 and 9 and a third card of rank 5 win one bet`() {
    val (table, result) = shootOnGates({}, 3, 9, 18);
    expectShotEnded(
        table,
        result,
        18,
        Outcome.Win,
        TEST_BLIND,
        10 * TEST_BLIND,
        TEST_BLIND,
    );
    // One UpkeepState when the Shoot clears the turn, one when the round of p2 starts.
    val upkeeps = eventsOf<UpkeepState>(result, table.address);
    expect(upkeeps.size()).toEqual(2);
    expect(upkeeps.get(0).roundId).toEqual(1);
    expect(upkeeps.get(0).playerOnTurn == null).toBeTrue();
    expect(upkeeps.get(0).turnDeadline).toEqual(0);
    expect(upkeeps.get(1)).toEqual(table.getUpkeepState());
}

get fun `test round#2 gates 3 and 9 and a third card of rank 1 or 11 lose one bet`() {
    var thirds: array<int> = [1, 11];
    var index = 0;
    while (index < thirds.size()) {
        val third = thirds.get(index);
        val (table, result) = shootOnGates({ turnTime: 60 + index }, 3, 9, third);
        expectShotEnded(
            table,
            result,
            third,
            Outcome.Lose,
            TEST_BLIND,
            8 * TEST_BLIND,
            3 * TEST_BLIND,
        );
        index += 1;
    }
}

get fun `test round#2 gates 3 and 9 and a third card of rank 3 or 9 lose two bets`() {
    // Rank 3 of suit 1 and rank 9 of suit 1.
    var thirds: array<int> = [16, 22];
    var index = 0;
    while (index < thirds.size()) {
        val third = thirds.get(index);
        val (table, result) = shootOnGates({ turnTime: 70 + index }, 3, 9, third);
        expectShotEnded(
            table,
            result,
            third,
            Outcome.Post,
            2 * TEST_BLIND,
            7 * TEST_BLIND,
            4 * TEST_BLIND,
        );
        index += 1;
    }
}

get fun `test round#2 a loss that makes the balance 0 removes the map entry`() {
    // Each balance is blind + 2 × bet. A post loss takes 2 × bet after the blind.
    val (table, result) = shootOnGates({ balance: 3 * TEST_BLIND }, 3, 9, 16);
    expectShotEnded(
        table,
        result,
        16,
        Outcome.Post,
        2 * TEST_BLIND,
        0,
        4 * TEST_BLIND,
    );
    val balances = table.getBalances();
    expect(balances.exists(player(1).address)).toBeFalse();
    // Positive: p2 keeps a balance above 0, so p2 keeps its entry.
    expect(balances.exists(player(2).address)).toBeTrue();
    expect(table.getBalance(player(2).address)).toEqual(2 * TEST_BLIND);
}

get fun `test round#1 on gates of rank 0 and 12 the player on turn can shoot`() {
    val (table, result) = shootOnGates({}, 0, 12, 18);
    expectShotEnded(
        table,
        result,
        18,
        Outcome.Win,
        TEST_BLIND,
        10 * TEST_BLIND,
        TEST_BLIND,
    );
}

get fun `test round#2 with gate ranks that differ the RoundEnded choice is null`() {
    // The Shoot holds the choice High. The table ignores it, so the event holds no choice.
    val (table, result) = shootOnGates({ turnTime: 80 }, 3, 9, 18, Choice.High);
    expectShotEnded(
        table,
        result,
        18,
        Outcome.Win,
        TEST_BLIND,
        10 * TEST_BLIND,
        TEST_BLIND,
    );
    expect(expectEvent<RoundEnded>(result, table.address).choice == null).toBeTrue();
}

// Shoots on the equal gates of rank 6 with `choice` and the third card `third`. `salt` makes a
// different table address for each call in one test. Expects the outcome of the result table.
fun expectEqualGateShot(
    salt: int,
    choice: Choice,
    third: int,
    outcome: Outcome,
    amount: int,
    p1Balance: int,
    pot: int,
) {
    val (table, result) = shootOnGates({ turnTime: 100 + salt }, 6, 19, third, choice);
    expectShotEnded(
        table,
        result,
        third,
        outcome,
        amount,
        p1Balance,
        pot,
    );
    expect(expectEvent<RoundEnded>(result, table.address).choice! == choice).toBeTrue();
}

get fun `test round#3 equal gates 6 with high and a third card of rank 8 win one bet`() {
    expectEqualGateShot(
        0,
        Choice.High,
        8,
        Outcome.Win,
        TEST_BLIND,
        10 * TEST_BLIND,
        TEST_BLIND,
    );
    expectEqualGateShot(
        1,
        Choice.High,
        2,
        Outcome.Lose,
        TEST_BLIND,
        8 * TEST_BLIND,
        3 * TEST_BLIND,
    );
    expectEqualGateShot(
        2,
        Choice.Low,
        2,
        Outcome.Win,
        TEST_BLIND,
        10 * TEST_BLIND,
        TEST_BLIND,
    );
    expectEqualGateShot(
        3,
        Choice.Low,
        8,
        Outcome.Lose,
        TEST_BLIND,
        8 * TEST_BLIND,
        3 * TEST_BLIND,
    );
}

get fun `test round#3 equal gates 6 and a third card of rank 6 lose three bets for each choice`() {
    // Rank 6 of suit 2 is the card 32.
    expectEqualGateShot(
        4,
        Choice.High,
        32,
        Outcome.SameRank,
        3 * TEST_BLIND,
        6 * TEST_BLIND,
        5 * TEST_BLIND,
    );
    expectEqualGateShot(
        5,
        Choice.Low,
        32,
        Outcome.SameRank,
        3 * TEST_BLIND,
        6 * TEST_BLIND,
        5 * TEST_BLIND,
    );
}

get fun `test round#3 a Shoot on equal gates with no choice fails with 1403 and changes nothing`() {
    val table = deployTestTable({ turnTime: 110 });
    queueCards(table, [6, 19, 8, 28, 35]);
    table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true });
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    val before = table.snapshot();
    val result = table.sendShoot(
        player(1).address,
        TEST_BLIND,
        null,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1403 });
    expect(table.snapshot()).toEqual(before);
    // Positive: the same Shoot with a choice succeeds.
    val ok = table.sendShoot(
        player(1).address,
        TEST_BLIND,
        Choice.High,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(ok).toHaveSuccessfulTx({ to: table.address });
}

get fun `test round#7 equal aces with low succeed`() {
    // The aces 0 and 13. Low cannot win: a third card of rank 5 loses 1×, rank 0 loses 3×.
    val (table, result) = shootOnGates({ turnTime: 120 }, 0, 13, 5, Choice.Low);
    expectShotEnded(
        table,
        result,
        5,
        Outcome.Lose,
        TEST_BLIND,
        8 * TEST_BLIND,
        3 * TEST_BLIND,
    );
    val (table2, result2) = shootOnGates({ turnTime: 121 }, 0, 13, 26, Choice.Low);
    expectShotEnded(
        table2,
        result2,
        26,
        Outcome.SameRank,
        3 * TEST_BLIND,
        6 * TEST_BLIND,
        5 * TEST_BLIND,
    );
}

get fun `test round#7 equal kings with high succeed`() {
    // The kings 12 and 25. High cannot win: a third card of rank 5 loses 1×.
    val (table, result) = shootOnGates({ turnTime: 130 }, 12, 25, 5, Choice.High);
    expectShotEnded(
        table,
        result,
        5,
        Outcome.Lose,
        TEST_BLIND,
        8 * TEST_BLIND,
        3 * TEST_BLIND,
    );
}

// Shoot limits. A table with p1 and p2 joined and the queue `cards`. The options set the address:
// two tables with the same options are the same table.
fun joinedTable(opts: TableOptions, cards: array<int>, players: int = 2): TestGameTable {
    val table = deployTestTable(opts);
    queueCards(table, cards);
    var i = 1;
    while (i <= players) {
        table.sendJoin(player(i).address, { value: MIN_TON_JOIN, bounce: true });
        i += 1;
    }
    return table;
}

// A Shoot that the table rejects with `exitCode`. The getters hold the same values after it.
fun expectShootRejected(table: TestGameTable, from: address, bet: int, exitCode: int) {
    val before = table.snapshot();
    val result = table.sendShoot(from, bet, null, { value: MIN_TON_SHOOT, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: exitCode });
    expect(table.snapshot()).toEqual(before);
}

fun expectShootAccepted(table: TestGameTable, from: address, bet: int) {
    val result = table.sendShoot(from, bet, null, { value: MIN_TON_SHOOT, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
}

// p1 has the gates 3 and 9 (ranks differ). The third card 18 wins.
const WIN_CARDS = [3, 9, 18, 28, 35]

get fun `test round#4 a bet below one blind fails with 1400`() {
    val table = joinedTable({ turnTime: 140 }, WIN_CARDS);
    expectShootRejected(table, player(1).address, TEST_BLIND - 1, 1400);
    // Positive: a bet of one blind passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND);
}

get fun `test round#4 a bet above the pot fails with 1401`() {
    val table = joinedTable({ turnTime: 141 }, WIN_CARDS);
    // The pot holds the blind of p1 only.
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    expectShootRejected(table, player(1).address, TEST_BLIND + 1, 1401);
    // Positive: a bet of exactly the pot passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND);
}

get fun `test round#4 a balance below two bets fails with 1402 when the gate ranks differ`() {
    // p1 pays the blind first, so the balance is 150 and the worst loss of a bet of 100 is 200.
    val low = joinedTable({ turnTime: 142, balance: 250 }, WIN_CARDS);
    expect(low.getBalance(player(1).address)).toEqual(150);
    expectShootRejected(low, player(1).address, TEST_BLIND, 1402);
    // Positive: with the balance 200 after the blind, the same bet passes.
    val enough = joinedTable({ turnTime: 143, balance: 300 }, WIN_CARDS);
    expect(enough.getBalance(player(1).address)).toEqual(2 * TEST_BLIND);
    expectShootAccepted(enough, player(1).address, TEST_BLIND);
}

get fun `test round#4 a balance below three bets fails with 1402 when the gate ranks are equal`() {
    // The gates 6 and 19 have the rank 6. The worst loss of a bet of 100 is 300.
    val cards = [6, 19, 8, 28, 35];
    val low = joinedTable({ turnTime: 144, balance: 350 }, cards);
    expect(low.getBalance(player(1).address)).toEqual(250);
    val before = low.snapshot();
    val result = low.sendShoot(
        player(1).address,
        TEST_BLIND,
        Choice.High,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(result).toHaveFailedTx({ to: low.address, exitCode: 1402 });
    expect(low.snapshot()).toEqual(before);
    // Positive: with the balance 300 after the blind, the same Shoot passes.
    val enough = joinedTable({ turnTime: 145, balance: 400 }, cards);
    expect(enough.getBalance(player(1).address)).toEqual(3 * TEST_BLIND);
    val ok = enough.sendShoot(
        player(1).address,
        TEST_BLIND,
        Choice.High,
        { value: MIN_TON_SHOOT, bounce: true },
    );
    expect(ok).toHaveSuccessfulTx({ to: enough.address });
}

// Round 1: p1 loses one bet on the gates 3 and 9 with the third card 14 (rank 1). The pot is then
// 3 blinds, and p2 is on turn with the gates 28 and 35. The queue ends with `third` for p2.
fun tableOfRound2(turnTime: int, third: int): TestGameTable {
    val table = joinedTable(
        { turnTime: turnTime },
        [
            3,
            9,
            14,
            28,
            35,
            third,
        ],
    );
    expectShootAccepted(table, player(1).address, TEST_BLIND);
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
    expect(table.getRound().turn!.player == player(2).address).toBeTrue();
    return table;
}

get fun `test round#4 a bet of exactly one blind succeeds`() {
    // The pot is 3 blinds, so the bet is the blind and below the pot.
    val table = tableOfRound2(146, 18);
    expectShootAccepted(table, player(2).address, TEST_BLIND);
    // The third card 18 wins one bet: p2 paid the blind and wins 100.
    expect(table.getBalance(player(2).address)).toEqual(10 * TEST_BLIND);
    expect(table.getLedger().pot).toEqual(2 * TEST_BLIND);
}

get fun `test round#4 a bet of exactly the pot succeeds`() {
    val table = tableOfRound2(147, 18);
    // The balance of p2 is 900 and covers the worst loss of 2 × 300.
    expect(table.getBalance(player(2).address)).toEqual(9 * TEST_BLIND);
    // The queue keeps the third card 18 and adds the gates 0 and 5 of p1. A random draw could
    // give adjacent gates, and then p2 would pay a second blind.
    queueCards(table, [18, 0, 5]);
    expectShootAccepted(table, player(2).address, 3 * TEST_BLIND);
    // The win of 300 empties the pot, so the pot check ends the pot. The next turn of p1 starts
    // the new pot and p1 pays its blind.
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    expect(table.getBalance(player(2).address)).toEqual(12 * TEST_BLIND);
}

get fun `test round#4 a Shoot from a player who is not on turn fails with 1301`() {
    val table = joinedTable({ turnTime: 148 }, WIN_CARDS);
    expectShootRejected(table, player(2).address, TEST_BLIND, 1301);
    // A player with no seat is not on turn either.
    expectShootRejected(table, player(3).address, TEST_BLIND, 1301);
    // Positive: the player on turn passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND);
}

get fun `test round#4 a Shoot when no turn waits fails with 1300`() {
    // One player of the two minimum players: no round starts, so no turn waits.
    val table = joinedTable({ turnTime: 149 }, WIN_CARDS, 1);
    expect(table.getRound().turn == null).toBeTrue();
    expectShootRejected(table, player(1).address, TEST_BLIND, 1300);
    // Positive: with the second player, the turn waits and the same Shoot passes.
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    expectShootAccepted(table, player(1).address, TEST_BLIND);
}

// Pass. p1 has the gates 3 and 9 (ranks differ) and p2 has the gates 28 and 35. The options set
// the address: two tables with the same options are the same table.
const PASS_CARDS = [3, 9, 28, 35]

fun expectPassRejected(table: TestGameTable, from: address, exitCode: int) {
    val before = table.snapshot();
    val result = table.sendPass(from, { value: MIN_TON_PASS, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: exitCode });
    expect(table.snapshot()).toEqual(before);
}

get fun `test round#5 a Pass moves no money and passes the turn`() {
    val table = joinedTable({ turnTime: 150 }, PASS_CARDS);
    val p1 = player(1).address;
    val p1Balance = table.getBalance(p1);
    val p2Balance = table.getBalance(player(2).address);
    val pot = table.getLedger().pot;
    val result = table.sendPass(p1, { value: MIN_TON_PASS, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    // The blind that p1 paid at the turn start stays in the pot: it is the only cost.
    expect(pot).toEqual(TEST_BLIND);
    expect(table.getBalance(p1)).toEqual(p1Balance);
    expect(table.getBalance(player(2).address)).toEqual(p2Balance - TEST_BLIND);
    expect(table.getLedger().pot).toEqual(pot + TEST_BLIND);
    val ended = expectEvent<RoundEnded>(result, table.address);
    expect(ended.roundId).toEqual(1);
    expect(ended.player == p1).toBeTrue();
    expect(ended.outcome == Outcome.Pass).toBeTrue();
    expect(ended.thirdCard == null).toBeTrue();
    expect(ended.choice == null).toBeTrue();
    expect(ended.bet).toEqual(0);
    expect(ended.amount).toEqual(0);
    val round = table.getRound();
    expect(round.roundId).toEqual(2);
    expect(round.turn!.player == player(2).address).toBeTrue();
}

get fun `test round#5 a Pass from a player who is not on turn fails with 1301 and changes nothing`() {
    val table = joinedTable({ turnTime: 151 }, PASS_CARDS);
    expectPassRejected(table, player(2).address, 1301);
    // A player with no seat is not on turn either.
    expectPassRejected(table, player(3).address, 1301);
    // Positive: the player on turn passes the same check.
    expect(
        table.sendPass(player(1).address, { value: MIN_TON_PASS, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
}

get fun `test round#5 a Pass from the maintainer fails and changes nothing`() {
    val table = joinedTable({ turnTime: 152 }, PASS_CARDS);
    expectPassRejected(table, maintainer().address, 1301);
    // Positive: the player on turn can pass.
    expect(
        table.sendPass(player(1).address, { value: MIN_TON_PASS, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
}
