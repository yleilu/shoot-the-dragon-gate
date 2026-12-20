// Table rule tests. Each test sets the cards of its table with `SetNextCards` and sends messages.

import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/table-messages"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/rules-setup"
import "@tests/helpers/table-setup"

// A Shoot that the table rejects with `exitCode`. The getters hold the same values after it.
fun expectShootRejected(
    table: TestGameTable,
    from: address,
    bet: int,
    choice: Choice?,
    exitCode: int,
) {
    val before = table.snapshot();
    val result = table.sendShoot(from, bet, choice, { value: MIN_TON_SHOOT, bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: exitCode });
    expect(table.snapshot()).toEqual(before);
}

fun expectShootAccepted(table: TestGameTable, from: address, bet: int, choice: Choice?) {
    val result = table.sendShoot(from, bet, choice, { value: MIN_TON_SHOOT, bounce: true });
    expect(result).toHaveSuccessfulTx({ to: table.address });
}

// p1 has the gates 3 and 9 (ranks differ). The hit card 18 wins.
const WIN_CARDS = [3, 9, 18, 28, 35]

get fun `test round#4 a bet below one blind fails with 1400`() {
    val table = joinedTable({ tableIndex: 140 }, WIN_CARDS);
    expectShootRejected(table, player(1).address, TEST_BLIND - 1, null, 1400);
    // Positive: a bet of one blind passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND, null);
}

get fun `test round#4 a bet above the pot fails with 1401`() {
    val table = joinedTable({ tableIndex: 141 }, WIN_CARDS);
    // The pot holds the blind of p1 only.
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    expectShootRejected(table, player(1).address, TEST_BLIND + 1, null, 1401);
    // Positive: a bet of exactly the pot passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND, null);
}

get fun `test round#4 a balance below two bets fails with 1402 when the gate ranks differ`() {
    // p1 pays the blind first, so the balance is 150 and the worst loss of a bet of 100 is 200.
    val low = joinedTable({ tableIndex: 142, balance: 250 }, WIN_CARDS);
    expect(low.getBalance(player(1).address)).toEqual(150);
    expectShootRejected(low, player(1).address, TEST_BLIND, null, 1402);
    // Positive: with the balance 200 after the blind, the same bet passes.
    val enough = joinedTable({ tableIndex: 143, balance: 300 }, WIN_CARDS);
    expect(enough.getBalance(player(1).address)).toEqual(2 * TEST_BLIND);
    expectShootAccepted(enough, player(1).address, TEST_BLIND, null);
}

get fun `test round#4 a balance below three bets fails with 1402 when the gate ranks are equal`() {
    // The gates 6 and 19 have the rank 6. The worst loss of a bet of 100 is 300.
    val cards = [6, 19, 8, 28, 35];
    val low = joinedTable({ tableIndex: 144, balance: 350 }, cards);
    expect(low.getBalance(player(1).address)).toEqual(250);
    expectShootRejected(low, player(1).address, TEST_BLIND, Choice.High, 1402);
    // Positive: with the balance 300 after the blind, the same Shoot passes.
    val enough = joinedTable({ tableIndex: 145, balance: 400 }, cards);
    expect(enough.getBalance(player(1).address)).toEqual(3 * TEST_BLIND);
    expectShootAccepted(enough, player(1).address, TEST_BLIND, Choice.High);
}

// Round 1: p1 loses one bet on the gates 3 and 9 with the hit card 14 (rank 1). The pot is then
// 3 blinds, and p2 is on turn with the gates 28 and 35. The queue ends with `hit` for p2.
fun tableOfRound2(turnTime: int, hit: int): TestGameTable {
    val table = joinedTable(
        { turnTime: turnTime },
        [
            3,
            9,
            14,
            28,
            35,
            hit,
        ],
    );
    expectShootAccepted(table, player(1).address, TEST_BLIND, null);
    expect(table.getLedger().pot).toEqual(3 * TEST_BLIND);
    expect(table.getRound().turn!.player == player(2).address).toBeTrue();
    return table;
}

get fun `test round#4 a bet of exactly one blind succeeds`() {
    // The pot is 3 blinds, so the bet is the blind and below the pot.
    val table = tableOfRound2(146, 18);
    expectShootAccepted(table, player(2).address, TEST_BLIND, null);
    // The hit card 18 wins one bet: p2 paid the blind and wins 100.
    expect(table.getBalance(player(2).address)).toEqual(10 * TEST_BLIND);
    expect(table.getLedger().pot).toEqual(2 * TEST_BLIND);
}

get fun `test round#4 a bet of exactly the pot succeeds`() {
    val table = tableOfRound2(147, 18);
    // The balance of p2 is 900 and covers the worst loss of 2 × 300.
    expect(table.getBalance(player(2).address)).toEqual(9 * TEST_BLIND);
    // The queue keeps the hit card 18 and adds the gates 0 and 5 of p1. A random draw could
    // give adjacent gates, and then p2 would pay a second blind.
    queueCards(table, [18, 0, 5]);
    expectShootAccepted(table, player(2).address, 3 * TEST_BLIND, null);
    // The win of 300 empties the pot, so the pot check ends the pot. The next turn of p1 starts
    // the new pot and p1 pays its blind.
    expect(table.getLedger().pot).toEqual(TEST_BLIND);
    expect(table.getBalance(player(2).address)).toEqual(12 * TEST_BLIND);
}

get fun `test round#4 a Shoot from a player who is not on turn fails with 1301`() {
    val table = joinedTable({ tableIndex: 148 }, WIN_CARDS);
    expectShootRejected(table, player(2).address, TEST_BLIND, null, 1301);
    // A player with no seat is not on turn either.
    expectShootRejected(table, player(3).address, TEST_BLIND, null, 1301);
    // Positive: the player on turn passes the same check.
    expectShootAccepted(table, player(1).address, TEST_BLIND, null);
}

get fun `test round#4 a Shoot when no turn waits fails with 1300`() {
    // One player of the two minimum players: no round starts, so no turn waits.
    val table = joinedTable({ tableIndex: 149 }, WIN_CARDS, 1);
    expect(table.getRound().turn == null).toBeTrue();
    expectShootRejected(table, player(1).address, TEST_BLIND, null, 1300);
    // Positive: with the second player, the turn waits and the same Shoot passes.
    table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true });
    expectShootAccepted(table, player(1).address, TEST_BLIND, null);
}
