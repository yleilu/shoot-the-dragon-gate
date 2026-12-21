// The fee parts of a step, the size of a sent message, and the tables of the fee tests.
import "@stdlib/gas-payments"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/tlb/maybe"
import "@acton/types/transaction"
import "@contracts/table-messages"
import "@wrappers/TestGameTable.gen"
import "table-setup"

// The gas fee that the emulator charged for `tx`. Expects a VM compute phase with a fee above 0.
fun chargedGasFee(tx: TlbTransaction): coins {
    var gasFees = 0;
    val description = tx.description.load();
    if (description is TlbTransOrd) {
        val compute = description.computePh;
        if (compute is TlbTrComputeVm) {
            gasFees = compute.gasFees;
        }
    }
    expect(gasFees > 0).toBeTrue();
    return gasFees;
}

// The gas fee of `tx` for a bound: the charged fee, or the fee of its gas at the gas prices of
// config parameter 21 when the emulator charges less.
fun gasFeeOf(tx: TlbTransaction): coins {
    return max(chargedGasFee(tx), calculateGasFee(BASECHAIN, tx.getUsedGas()));
}

// The forward fees of all messages that `tx` sent, its events included. 0 when it sent none.
fun forwardFeesOf(tx: TlbTransaction): coins {
    val description = tx.description.load();
    if (description is TlbTransOrd) {
        val action = description.action;
        if (action is TlbJust<Cell<TlbTrActionPhase>>) {
            val fees = action.value.load().totalFwdFees;
            if (fees is TlbJust<coins>) {
                return fees.value;
            }
        }
    }
    return 0;
}

// The fees of one step: the gas fee of `tx` and the forward fees of its messages.
fun stepFeesOf(tx: TlbTransaction): coins {
    return gasFeeOf(tx) + forwardFeesOf(tx);
}

// The bits and the cells of a message for its forward fee: the message tree less its root cell.
struct MessageSize {
    bits: int
    cells: int
}

// The size of out message `index` of `tx`, in the order of the send.
fun outMessageSize(tx: TlbTransaction, index: int): MessageSize {
    val message = tx.messages.load().outMsgs.mustGet(index) as cell;
    val (cells, bits, _) = message.calculateSizeStrict(10000);
    val root = message.beginParse().remainingBitsCount();
    return { bits: bits - root, cells: cells - 1 };
}

// Expects that out message `index` of `tx` has at most `bits` and `cells`.
fun expectMessageSizeAtMost(tx: TlbTransaction, index: int, bits: int, cells: int) {
    val size = outMessageSize(tx, index);
    expect(size.bits <= bits).toBeTrue();
    expect(size.cells <= cells).toBeTrue();
}

fun joinBody(): cell {
    return Join {}.toCell();
}

fun leaveBody(): cell {
    return Leave {}.toCell();
}

// A Shoot of one blind. The gate ranks differ, so the choice is not needed.
fun shootBody(): cell {
    return Shoot {
        bet: TEST_BLIND,
        choice: null,
    }.toCell();
}

// The sender of the Leave has a seat, so the minimum check runs and the exact minimum passes.
fun tableWithSeat(): TestGameTable {
    val table = deployTestTable({ minPlayers: 3 });
    table.sendJoin(player(1).address, { value: grams("1"), bounce: true });
    return table;
}

// p1 is on turn with the gates 3 and 9, so the Shoot of p1 passes all checks before the TON check.
// The queue also holds the hit card and the gates of p2.
fun tableWithTurn(): TestGameTable {
    val table = deployTestTable({ minPlayers: 2 });
    queueCards(
        table,
        [3, 9, 18, 28, 35],
    );
    table.sendJoin(player(1).address, { value: grams("1"), bounce: true });
    table.sendJoin(player(2).address, { value: grams("1"), bounce: true });
    return table;
}

// The turn of p1 is expired, so a Timeout of the maintainer passes all checks before the TON check.
fun tableWithExpiredTurn(): TestGameTable {
    val table = tableWithTurn();
    testing.setNow(table.getUpkeepState().turnDeadline);
    return table;
}

fun timeoutBodyOf(table: TestGameTable): cell {
    return Timeout { roundId: table.getUpkeepState().roundId }.toCell();
}
