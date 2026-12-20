import "@acton/testing/expect"
import "@acton/tlb/maybe"
// The fee parts of a worst path: the gas fee at the network gas price and the forward fees.
import "@acton/types/transaction"

// The gas price of config parameter 21 on mainnet and on testnet: 66.667 nanoton per gas, read
// through toncenter on 2026-12-19. The unit is 1/1000 nanoton per gas.
const NETWORK_GAS_PRICE_MILLI = 66667

// The fee of `gas` at the network gas price, rounded up to 1 nanoton.
fun networkGasFee(gas: int): coins {
    return mulDivCeil(gas, NETWORK_GAS_PRICE_MILLI, 1000);
}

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

// The gas fee of `tx` for the bound: the charged fee, or the fee of its gas at the network gas
// price when the emulator charges less.
fun gasFeeOf(tx: TlbTransaction): coins {
    return max(chargedGasFee(tx), networkGasFee(tx.getUsedGas()));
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

// The fees of one step of a worst path: the gas fee of `tx` and the forward fees of its messages.
fun stepFeesOf(tx: TlbTransaction): coins {
    return gasFeeOf(tx) + forwardFeesOf(tx);
}
