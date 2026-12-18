// The deposit helpers of the money tests (contracts/jetton.md, Deposit).
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/table-messages"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@jetton/contracts/storage"
import "table-setup"

// The jetton wallet of `owner` for the table jetton. For a table, this is its table wallet.
fun walletOf(owner: address): address {
    return jettonMinter().getWalletAddress(owner);
}

// The jetton balance of the wallet of `owner`. 0 while that wallet is not deployed.
fun jettonBalanceOf(owner: address): int {
    val wallet = walletOf(owner);
    if (!scripts.isContractDeployed(wallet)) {
        return 0;
    }
    val data: JettonWalletDataReply = net.runGetMethod(wallet, "get_wallet_data");
    return data.jettonBalance;
}

// provisional, not measured: Task 19 measures the notification handler
const DEPOSIT_FORWARD_TON: coins = ton("0.05")

// An inline forward payload with no data.
fun emptyForwardPayload(): slice {
    return beginCell().storeUint(0, 1).endCell().beginParse();
}

// The jetton admin mints `amount` to `to` with DEPOSIT_FORWARD_TON. The wallet of `to` sends a
// transfer notification with no transfer initiator to `to`.
fun mintTo(minter: JettonMinter, to: address, amount: int): SendResultList {
    val result = minter.sendMintNewJettons(
        jettonAdmin().address,
        0,
        to,
        grams("0.3"),
        {
            queryId: 0,
            jettonAmount: amount,
            transferInitiator: null,
            sendExcessesTo: jettonAdmin().address,
            forwardTonAmount: DEPOSIT_FORWARD_TON,
            forwardPayload: emptyForwardPayload(),
        },
        { value: grams("1") },
    );
    expect(result).toHaveSuccessfulTx({ to: minter.getWalletAddress(to) });
    return result;
}

// `from` sends AskToTransfer to its own jetton wallet: `amount` to `to`, with `forwardTon` and
// `forwardPayload`. The excess goes back to `from`.
fun sendJettons(
    minter: JettonMinter,
    from: Treasury,
    to: address,
    amount: int,
    forwardTon: coins,
    forwardPayload: slice,
): SendResultList {
    val transfer = createMessage({
        bounce: true,
        value: grams("1"),
        dest: minter.getWalletAddress(from.address),
        body: AskToTransfer {
            queryId: 0,
            jettonAmount: amount,
            transferRecipient: to,
            sendExcessesTo: from.address,
            customPayload: null,
            forwardTonAmount: forwardTon,
            forwardPayload: forwardPayload,
        },
    });
    return net.send(from.address, transfer);
}

// A deposit of `amount` to `table` (contracts/jetton.md, Deposit, step 1). `table` is a
// TestGameTable or a GameTable.
fun deposit<T>(table: T, minter: JettonMinter, from: Treasury, amount: int): SendResultList {
    return sendJettons(
        minter,
        from,
        table.address,
        amount,
        DEPOSIT_FORWARD_TON,
        emptyForwardPayload(),
    );
}

// The ledger equation of table.md, Ledger: the sum of all balances and the pot equals
// acceptedTotal less withdrawnTotal. `table` is a TestGameTable or a GameTable.
fun expectLedgerBalanced<T>(table: T) {
    val ledger = table.getLedger();
    val balances = table.getBalances();
    var sum = 0;
    var r = balances.findFirst();
    while (r.isFound) {
        sum += r.loadValue();
        r = balances.iterateNext(r);
    }
    expect(sum + ledger.pot).toEqual(ledger.acceptedTotal - ledger.withdrawnTotal);
}

// `from` sends a Withdraw of `amount` to `table` with `value` TON. `table` is a TestGameTable or a
// GameTable.
fun sendWithdraw<T>(
    table: T,
    from: address,
    amount: int,
    value: coins = MIN_TON_WITHDRAW,
): SendResultList {
    val body: cell = Withdraw { amount: amount }.toCell();
    return table.sendAny(from, body, { value: value, bounce: true });
}
