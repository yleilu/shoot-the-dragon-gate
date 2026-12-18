import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/rules"
import "@contracts/shoe"
import "@contracts/table-storage"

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

get fun `test cards#1 a full shoe holds deck count times 52 cards`() {
    val one = Shoe.full(1);
    expect(one.cardsLeft).toEqual(52);
    val fifteen = Shoe.full(15);
    expect(fifteen.cardsLeft).toEqual(780);
    var value = 0;
    while (value < 52) {
        expect(one.countOf(value)).toEqual(1);
        expect(fifteen.countOf(value)).toEqual(15);
        value += 1;
    }
}

get fun `test cards#1 a draw removes the drawn card from the shoe`() {
    var shoe = Shoe.full(1);
    var source: cell? = null;
    var seen = 0;
    var drawn = 0;
    while (drawn < 52) {
        val value = shoe.draw(mutate source, randomPick);
        expect(seen & (1 << value)).toEqual(0);
        seen |= 1 << value;
        drawn += 1;
    }
    expect(seen).toEqual((1 << 52) - 1);
    expect(shoe.cardsLeft).toEqual(0);
}

get fun `test cards#1 the shoe needs a reshuffle only below half`() {
    var shoe = Shoe.full(1);
    var value = 0;
    while (value < 26) {
        shoe.takeValue(value);
        value += 1;
    }
    expect(shoe.cardsLeft).toEqual(26);
    expect(shoe.needsReshuffle(1)).toBeFalse();
    shoe.takeValue(26);
    expect(shoe.cardsLeft).toEqual(25);
    expect(shoe.needsReshuffle(1)).toBeTrue();
}

get fun `test cards#2 a draw with the same seed gives the same card`() {
    testing.setRandomSeed(7);
    var first = Shoe.full(1);
    var source: cell? = null;
    val a = first.draw(mutate source, randomPick);
    testing.setRandomSeed(7);
    var second = Shoe.full(1);
    val b = second.draw(mutate source, randomPick);
    expect(a).toEqual(b);
}

get fun `test cards#2 a draw follows the seed so other seeds give other cards`() {
    var source: cell? = null;
    testing.setRandomSeed(1);
    var shoe = Shoe.full(1);
    val first = shoe.draw(mutate source, randomPick);
    var differs = false;
    var seed = 2;
    while (seed < 30) {
        testing.setRandomSeed(seed);
        var other = Shoe.full(1);
        differs = differs || other.draw(mutate source, randomPick) != first;
        seed += 1;
    }
    expect(differs).toBeTrue();
}
