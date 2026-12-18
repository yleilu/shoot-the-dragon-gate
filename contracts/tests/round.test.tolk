import "@acton/testing/expect"
import "@contracts/rules"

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
