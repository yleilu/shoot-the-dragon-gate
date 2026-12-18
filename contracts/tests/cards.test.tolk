import "@acton/testing/expect"
import "@contracts/rules"

get fun `test cards#1 the rank of each card value is the value modulo 13`() {
    var value = 0;
    while (value < 52) {
        expect(rankOf(value)).toEqual(value % 13);
        value += 1;
    }
    expect(rankOf(0)).toEqual(0);
    expect(rankOf(13)).toEqual(0);
    expect(rankOf(12)).toEqual(12);
    expect(rankOf(51)).toEqual(12);
}
