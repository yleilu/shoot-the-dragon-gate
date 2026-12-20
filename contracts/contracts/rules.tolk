// Pure card rules. No storage reads.

// Rank of a card value (0 to 51): the ace is 0, the king is 12.
fun rankOf(card: int): int {
    return card % 13;
}

// Two gate cards are adjacent when their ranks differ by exactly 1.
// The ace (rank 0) and the king (rank 12) are not adjacent.
fun gatesAdjacent(gate1: int, gate2: int): bool {
    val diff = rankOf(gate1) - rankOf(gate2);
    return diff == 1 || diff == -1;
}

enum Choice {
    Low = 0
    High = 1
}

enum Outcome {
    Adjacent = 0
    Win = 1
    Lose = 2
    Post = 3
    SameRank = 4
    Pass = 5
    Timeout = 6
    Leave = 7
}

// toPot > 0: the player pays the pot. toPot < 0: the pot pays the player.
struct ShootResult {
    outcome: Outcome
    toPot: int
}

// The worst loss is 2 times the bet, or 3 times the bet when the gate ranks are equal.
fun worstLossFactor(gate1: int, gate2: int): int {
    return rankOf(gate1) == rankOf(gate2) ? 3 : 2;
}

// Result of a shot, for gate cards that are not adjacent. The gate order has no effect.
// With equal gate ranks, a null choice counts as High.
fun shootResult(gate1: int, gate2: int, hitCard: int, choice: Choice?, bet: int): ShootResult {
    val rank1 = rankOf(gate1);
    val rank2 = rankOf(gate2);
    val r = rankOf(hitCard);
    if (rank1 == rank2) {
        if (r == rank1) {
            return { outcome: Outcome.SameRank, toPot: 3 * bet };
        }
        val highWins = r > rank1;
        val lowChosen = choice != null && choice == Choice.Low;
        val win = lowChosen ? !highWins : highWins;
        return win ? { outcome: Outcome.Win, toPot: -bet } : { outcome: Outcome.Lose, toPot: bet };
    }
    val low = min(rank1, rank2);
    val high = max(rank1, rank2);
    if (r == low || r == high) {
        return { outcome: Outcome.Post, toPot: 2 * bet };
    }
    return r > low && r < high
        ? { outcome: Outcome.Win, toPot: -bet }
        : { outcome: Outcome.Lose, toPot: bet };
}
