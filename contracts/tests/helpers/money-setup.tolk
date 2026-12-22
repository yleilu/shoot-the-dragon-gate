// The deposit, withdraw and bounce helpers of the money tests (contracts/jetton.md).
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/big_array"
import "@acton/types/message"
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

// The forward TON of a test deposit: 1.5 times the fees of the notification handler on a deposit
// that adds a new balance, rounded up to 0.01 TON. contracts/jetton.md, Open questions, asks which
// minimum forward TON a deposit must carry. This value is the measured answer for the tests.
// covers the worst path (tests/jetton.test.tolk): 37012 gas, measured with Acton 1.2.1
const DEPOSIT_FORWARD_TON: coins = ton("0.01")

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

// `from` sends a Withdraw of `amount` to `table` with `value` TON, or with the minimum TON when
// `value` is null. `table` is a TestGameTable or a GameTable.
fun sendWithdraw<T>(
    table: T,
    from: address,
    amount: int,
    value: coins? = null,
): SendResultList {
    val body: cell = Withdraw { amount: amount }.toCell();
    val ton = value == null ? minTonWithdraw() : value;
    return table.sendAny(from, body, { value: ton, bounce: true });
}

// The body of a bounce as the network builds it for BounceMode.Only256BitsOfBody: the prefix
// 0xFFFFFFFF, then the first 256 bits of `sent`, or all of `sent` when it is shorter.
fun bouncedBodyOf(sent: cell): cell {
    val bits = sent.beginParse();
    return beginCell()
        .storeUint(0xFFFFFFFF, 32)
        .storeSlice(bits.getFirstBits(min(bits.remainingBitsCount(), 256)))
        .endCell();
}

// `from` delivers a bounced message with `body` to `table`: one transaction, with no delivery of
// its out messages. `table` is a TestGameTable or a GameTable.
fun deliverBounce<T>(table: T, from: address, body: cell): SendResultList {
    val bounced = createMessage({
        bounce: false,
        value: grams("0.05"),
        dest: table.address,
        body: body,
    }).bounced();
    var step = testing.processSingleTraceStep(from, bounced);
    // In Acton 1.2.1 a single step leaves `externals` empty and keeps the events in
    // `outMessages`. Copy each external-out message (tag 0b11) to `externals` for the event helpers.
    var externals: ExtOutList = [];
    var index = 0;
    while (index < step.outMessages.size()) {
        val message = step.outMessages.atCell(index);
        if (message.beginParse().preloadUint(2) == 3) {
            externals.push(message);
        }
        index += 1;
    }
    step.externals = externals;
    return BigArray<SendResult>.createFromArray([step]);
}

// `from` sends a Withdraw of `amount` to `table` in one transaction. The AskToTransfer to the
// table wallet stays undelivered, so it cannot complete. Returns the AskToTransfer body. `table`
// is a TestGameTable or a GameTable.
fun withdrawUndelivered<T>(table: T, from: address, amount: int): cell {
    val withdraw = createMessage({
        bounce: true,
        value: minTonWithdraw(),
        dest: table.address,
        body: Withdraw { amount: amount },
    });
    val sent = testing.processSingleTraceStep(from, withdraw);
    // The two events come first. The AskToTransfer is the last out message.
    return sent.outMessages.at<AskToTransfer>(sent.outMessages.size() - 1).loadBody().toCell();
}
