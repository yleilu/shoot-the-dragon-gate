// The invariant fuzz tests of testing.md, Invariant fuzz tests: random games keep principle 2.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/big_array"
import "@acton/types/message"
import "@contracts/fees"
import "@contracts/rules"
import "@contracts/table-errors"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

// The step encoding. The input holds 32 steps of 8 bits, the lowest byte first. The low 3 bits of
// a step choose the action. Bits 3 and 4 choose the player p1 to p4. Bits 5 to 7 give a number k
// from 0 to 7 that sets the amount.
const FUZZ_STEPS = 32
const FUZZ_PLAYERS = 4

const STEP_DEPOSIT = 0
const STEP_JOIN = 1
const STEP_SHOOT = 2
const STEP_PASS = 3
const STEP_LEAVE = 4
const STEP_WITHDRAW = 5
const STEP_TIMEOUT = 6
const STEP_BOUNCE = 7

// A Withdraw whose jetton transfer the test holds back. The table wallet never processes the
// AskToTransfer. A later bounce step delivers its bounce in place of the transfer.
struct HeldTransfer {
    queryId: int
    amount: int
    body: cell
}

// The state of one random game. `held` lists the held transfers, the newest last. `heldTotal` is
// the sum of the held amounts that the table did not return to a balance.
struct FuzzGame {
    minter: JettonMinter
    held: array<HeldTransfer>
    heldTotal: int
}

// The sum of all player balances and the pot of `table`.
fun owedBy<T>(table: T): int {
    val balances = table.getBalances();
    var sum = table.getLedger().pot;
    var r = balances.findFirst();
    while (r.isFound) {
        sum += r.loadValue();
        r = balances.iterateNext(r);
    }
    return sum;
}

// True when the first transaction of `table` in `result` was aborted: the table rejected the step.
fun isRejected(result: SendResultList, table: address): bool {
    return result.findTransaction({ to: table, aborted: true }) != null;
}

// For a Shoot and a Pass, the players p1 to p3 stand for the player on turn, so that rounds go
// on. p4 stays p4, so that a Shoot or a Pass from a player who is not on turn also occurs.
fun senderOf<T>(table: T, playerBits: int, action: int): address {
    val turn = table.getRound().turn;
    if ((action == STEP_SHOOT || action == STEP_PASS) && playerBits < 3 && turn != null) {
        return turn.player;
    }
    return player(playerBits + 1).address;
}

// `from` sends a Withdraw of `amount` in one transaction. When the table accepts it, the
// AskToTransfer to the table wallet stays undelivered, and the game holds it.
fun holdWithdraw<T>(table: T, mutate game: FuzzGame, from: address, amount: int): SendResultList {
    val withdraw = createMessage({
        bounce: true,
        value: MIN_TON_WITHDRAW,
        dest: table.address,
        body: Withdraw { amount: amount },
    });
    val step = testing.processSingleTraceStep(from, withdraw);
    val result = BigArray<SendResult>.createFromArray([step]);
    if (!isRejected(result, table.address)) {
        // The two events come first. The AskToTransfer is the last out message.
        val sent = step.outMessages.at<AskToTransfer>(step.outMessages.size() - 1).loadBody();
        game.held.push({ queryId: sent.queryId, amount: sent.jettonAmount, body: sent.toCell() });
        game.heldTotal += sent.jettonAmount;
    }
    return result;
}

// The table wallet bounces the newest held transfer. The table returns the amount when its
// withdraw is still in flight. With no held transfer, the step does nothing.
fun bounceNewest<T>(table: T, mutate game: FuzzGame): SendResultList? {
    if (game.held.size() == 0) {
        return null;
    }
    val held = game.held.pop();
    val inFlight = table.getWithdrawsInFlight().exists(held.queryId);
    val result = deliverBounce(table, walletOf(table.address), bouncedBodyOf(held.body));
    if (inFlight) {
        game.heldTotal -= held.amount;
    }
    return result;
}

// Runs one step. Returns the result, or null for a bounce step with no held transfer.
fun runStep<T>(table: T, mutate game: FuzzGame, step: int): SendResultList? {
    val action = step & 7;
    val playerBits = (step >> 3) & 3;
    val k = step >> 5;
    val from = senderOf(table, playerBits, action);
    if (action == STEP_DEPOSIT) {
        val amount = (k + 1) * TEST_BLIND;
        mintTo(game.minter, from, amount);
        return deposit(table, game.minter, player(playerBits + 1), amount);
    }
    if (action == STEP_JOIN) {
        return table.sendJoin(from, { value: MIN_TON_JOIN, bounce: true });
    }
    if (action == STEP_SHOOT) {
        // A bet of k + 1 half blinds: 0.5 to 4 blinds. Equal gates need a choice.
        val turn = table.getRound().turn;
        var choice: Choice? = null;
        if (turn != null && turn.gate1 == turn.gate2) {
            choice = (k & 1) == 0 ? Choice.Low : Choice.High;
        }
        return table.sendShoot(
            from,
            (k + 1) * TEST_BLIND / 2,
            choice,
            { value: MIN_TON_SHOOT, bounce: true },
        );
    }
    if (action == STEP_PASS) {
        return table.sendPass(from, { value: MIN_TON_PASS, bounce: true });
    }
    if (action == STEP_LEAVE) {
        return table.sendLeave(from, { value: MIN_TON_LEAVE, bounce: true });
    }
    if (action == STEP_WITHDRAW) {
        // Bits 0 and 1 of k give 0, 3, 6 or 9 blinds. Bit 2 holds the transfer back.
        val amount = (k & 3) * 3 * TEST_BLIND;
        if ((k & 4) != 0) {
            return holdWithdraw(table, mutate game, from, amount);
        }
        return sendWithdraw(table, from, amount);
    }
    if (action == STEP_TIMEOUT) {
        // The maintainer sends a Timeout at the deadline of the turn.
        val round = table.getRound();
        if (round.turn != null) {
            testing.setNow(round.turn.deadline);
        }
        return table.sendTimeout(
            maintainer().address,
            round.roundId,
            { value: MIN_TON_TIMEOUT, bounce: true },
        );
    }
    return bounceNewest(table, mutate game);
}

// Seats p1 and p2, so that the first round starts. Then plays the 32 steps of `input` on `table`
// and checks principle 2 after each step.
fun playRandomGame<T>(table: T, input: int) {
    expect(
        table.sendJoin(player(1).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    expect(
        table.sendJoin(player(2).address, { value: MIN_TON_JOIN, bounce: true }),
    ).toHaveSuccessfulTx({ to: table.address });
    var game: FuzzGame = {
        minter: jettonMinter(),
        held: [],
        heldTotal: 0,
    };
    var index = 0;
    while (index < FUZZ_STEPS) {
        val step = (input >> (8 * index)) & 0xFF;
        val before = table.snapshot();
        val seatedBefore = table.getSeats();
        val result = runStep(table, mutate game, step);
        // A step that the table rejects changes nothing (principle 6).
        if (result != null && isRejected(result, table.address)) {
            expect(table.snapshot()).toEqual(before);
        }
        // money#2: a Withdraw from a seated player fails with SeatedWithdraw.
        val from = player(((step >> 3) & 3) + 1).address;
        if ((step & 7) == STEP_WITHDRAW && isSeatedIn(seatedBefore, from)) {
            expect(result!).toHaveFailedTx({
                to: table.address,
                exitCode: TableError.SeatedWithdraw as int,
            });
        }
        // The ledger equation of table.md, Ledger.
        expectLedgerBalanced(table);
        // The wallet check compares the jetton balance of the table wallet with the sum of all
        // balances and the pot, plus the amounts of the held transfers that the table did not
        // return. These are the withdraws in flight whose transfer has not completed. The test
        // sends no stray jettons, so the two sides are equal. Equality gives contracts/jetton.md,
        // Stray jettons: the table wallet never holds less than the ledger owes.
        expect(jettonBalanceOf(table.address)).toEqual(owedBy(table) + game.heldTotal);
        index += 1;
    }
}

// True when `who` has a seat in `seats`.
fun isSeatedIn(seats: map<uint32, Seat>, who: address): bool {
    var r = seats.findFirst();
    while (r.isFound) {
        if (r.loadValue().player == who) {
            return true;
        }
        r = seats.iterateNext(r);
    }
    return false;
}

// 30 runs: each test takes about 6 s, and the whole suite about 18 s in place of 12.5 s, measured
// on 2026-12-19. So the suite stays under 3 times its time. [test.fuzz] seed fixes the inputs.
@test.fuzz(30)
get fun `test testing#4 money#1 money#2 a random game keeps the sum of the balances and the pot equal to the deposits less the withdraws`(
    input: uint256,
) {
    val table = deployTestTable({ fundedPlayers: FUZZ_PLAYERS });
    playRandomGame(table, input);
}

@test.fuzz(30)
get fun `test testing#4 money#1 money#2 a random game on GameTable keeps the sum of the balances and the pot equal to the deposits less the withdraws`(
    input: uint256,
) {
    val table = deployGameTable({ fundedPlayers: FUZZ_PLAYERS }, TEST_SEED);
    playRandomGame(table, input);
}
