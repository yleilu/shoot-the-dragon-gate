import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/shoe"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "@tests/helpers/table-setup"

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

get fun `test cards#1 a direct deploy with 1 deck or 15 decks starts`() {
    val one = newTestTable({ deckCount: 1 });
    expect(
        one.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: one.address });
    expect(one.getShoe().cardsLeft).toEqual(52);
    val fifteen = newTestTable({ deckCount: 15 });
    expect(
        fifteen.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: fifteen.address });
    expect(fifteen.getShoe().cardsLeft).toEqual(780);
    val gameOne = newGameTable({ deckCount: 1 }, TEST_SEED);
    expect(
        gameOne.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: gameOne.address });
    val gameFifteen = newGameTable({ deckCount: 15 }, TEST_SEED);
    expect(
        gameFifteen.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: gameFifteen.address });
}

fun expectDeckCountRejected(deckCount: int, minPlayers: int = 2) {
    val test = newTestTable({ deckCount: deckCount, minPlayers: minPlayers });
    expectDeployRejected(
        test.deploy(maintainer().address, { value: grams("1") }),
        test.address,
        1000,
    );
    val game = newGameTable({ deckCount: deckCount, minPlayers: minPlayers }, TEST_SEED);
    expectDeployRejected(
        game.deploy(maintainer().address, { value: grams("1") }),
        game.address,
        1000,
    );
}

get fun `test cards#1 a direct deploy with 0 decks or 16 decks fails with 1000 and changes nothing`() {
    expectDeckCountRejected(0);
    expectDeckCountRejected(16);
    // The deck count is the first check: it wins over a bad minimum.
    expectDeckCountRejected(0, 1);
}

// A 1-deck table with 2 players. The queue holds 15 rounds of gates with 2 different cards
// each, and no gate pair is adjacent. The 2 joins start round 1, and 12 Pass messages start
// rounds 2 to 13. So 26 cards are left and the next round starts from them.
fun tableWith26CardsLeft(): TestGameTable {
    val table = deployTestTable({ deckCount: 1, minPlayers: 2 });
    var cards: array<int> = [];
    var round = 0;
    while (round < 15) {
        cards.push(round);
        cards.push(15 + round);
        round += 1;
    }
    queueCards(table, cards);
    expect(
        table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    var passes = 0;
    while (passes < 12) {
        passOnTurn(table);
        passes += 1;
    }
    expect(table.getRound().roundId).toEqual(13);
    return table;
}

fun passOnTurn(table: TestGameTable) {
    val onTurn = table.getRound().turn!.player;
    expect(
        table.sendPass(onTurn, { value: MIN_TON_PASS, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
}

get fun `test cards#1 a 1-deck table does not reshuffle before a round that starts with 26 cards`() {
    val table = tableWith26CardsLeft();
    expect(table.getShoe().cardsLeft).toEqual(26);
    passOnTurn(table);
    expect(table.getRound().roundId).toEqual(14);
    expect(table.getShoe().cardsLeft).toEqual(24);
}

get fun `test cards#1 a 1-deck table reshuffles before a round that starts with fewer than 26 cards`() {
    val table = tableWith26CardsLeft();
    passOnTurn(table);
    expect(table.getShoe().cardsLeft).toEqual(24);
    passOnTurn(table);
    expect(table.getRound().roundId).toEqual(15);
    expect(table.getShoe().cardsLeft).toEqual(50);
}

// The gate cards that GameTable draws when the Joins of p1 and p2 start round 1 and two Pass
// messages start the next rounds. An adjacent re-deal adds one round each time.
fun gatesAfterTwoPasses(seed: int): array<int> {
    val table = deployGameTable({}, seed);
    expect(
        table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    var gates = gatesOf(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true }),
        table.address,
    );
    var passes = 0;
    while (passes < 2) {
        val onTurn = table.getRound().turn!.player;
        appendAll(
            mutate gates,
            gatesOf(table.sendPass(onTurn, { value: MIN_TON_PASS, bounce: true }), table.address),
        );
        passes += 1;
    }
    // Each round has one RoundStarted event.
    expect(table.getRound().roundId).toEqual(gates.size() / 2);
    return gates;
}

// The gates of the first rounds of GameTable with the seed 42, from one recorded run. The seed
// mixes the contract address, so a change of the contract code changes this list.
fun recordedGatesOfSeed42(): array<int> {
    return [
        9,
        32,
        3,
        30,
        51,
        24,
        35,
        16,
        2,
        20,
    ];
}

get fun `test cards#2 with a fixed seed GameTable draws the recorded card sequence`() {
    expect(gatesAfterTwoPasses(42)).toEqual(recordedGatesOfSeed42());
}

get fun `test cards#2 with a different seed GameTable draws a different sequence`() {
    val gates = gatesAfterTwoPasses(43);
    expect(gates.size() >= 6).toBeTrue();
    expect(gates).toNotEqual(recordedGatesOfSeed42());
}
