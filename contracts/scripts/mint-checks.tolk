// The checks of scripts/mint-dgs.tolk on the trace of a mint.
import "@acton/emulation/network"
import "@acton/tlb/maybe"
import "@acton/types/big_array"
import "@acton/types/transaction"

// Whether the transaction is ordinary, is not aborted, has a successful compute phase, and has a
// successful action phase when it has one.
fun isSuccessfulTx(tx: TlbTransaction): bool {
    val description = tx.description.load();
    if (description !is TlbTransOrd || description.aborted) {
        return false;
    }
    if (description.computePh !is TlbTrComputeVm || !description.computePh.success) {
        return false;
    }
    val action = description.action;
    return action is TlbNone || action.value.load().success;
}

// Whether the trace holds a successful transaction on `account`. This function reads each
// transaction of the list. SendResultList.findTransaction() gives Acton only the LT range of the
// list, not the list. On a trace that waitForTrace() reads from a real network, it can find nothing.
fun hasSuccessfulTx(trace: SendResultList, account: address): bool {
    var i = 0;
    while (i < trace.size()) {
        val tx = trace.get(i).tx.load();
        if (tx.getAccountAddress(account.getWorkchain()) == account && isSuccessfulTx(tx)) {
            return true;
        }
        i += 1;
    }
    return false;
}
