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
