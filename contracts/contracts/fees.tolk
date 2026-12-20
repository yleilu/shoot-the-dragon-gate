import "@jetton/contracts/messages"
// The minimum TON of each message and the excess return (contracts/table.md, Gas and fees).
import "lobby-messages"
import "table-errors"
import "table-messages"

// Each minimum is 1.5 times the fees of the worst path, rounded up to 0.01 TON. The fees of the
// worst path are those of TestGameTable, plus the gas of the random draws of GameTable. The gas
// fees use 66.667 nanoton per gas (config parameter 21) when the emulator charges less. A gas test
// in the file of each comment checks each bound.

// covers the worst path (tests/table-fees.test.tolk): 289962 gas, measured with Acton 1.2.1
const MIN_TON_JOIN: coins = ton("0.06")
// covers the worst path (tests/table-fees.test.tolk): 295768 gas, measured with Acton 1.2.1
const MIN_TON_LEAVE: coins = ton("0.06")
// covers the worst path (tests/table-fees.test.tolk): 366268 gas, measured with Acton 1.2.1
const MIN_TON_SHOOT: coins = ton("0.07")
// covers the worst path (tests/table-fees.test.tolk): 310206 gas, measured with Acton 1.2.1
const MIN_TON_PASS: coins = ton("0.06")
// covers the worst path (tests/table-fees.test.tolk): 295314 gas, measured with Acton 1.2.1
const MIN_TON_TIMEOUT: coins = ton("0.06")
// Also covers the reply of the jetton master and the ResponseWalletAddress of the table, with the
// forward fees of both messages (contracts/jetton.md, Wallet discovery).
// covers the worst path (tests/table-fees-jetton.test.tolk): 57893 gas, measured with Acton 1.2.1
const MIN_TON_INIT_TABLE: coins = ton("0.01")
// Also covers both steps of the jetton transfer and both forward fees (contracts/jetton.md,
// Withdraw TON).
// covers the worst path (tests/jetton.test.tolk): 58370 gas, measured with Acton 1.2.1
const MIN_TON_WITHDRAW: coins = ton("0.01")

// Throws 1100 NotEnoughTon when the message carries less than `minimum`.
fun requireTon(in: TableInMessage, minimum: coins) {
    assert (in.valueCoins >= minimum) throw TableError.NotEnoughTon as int;
}

// The TON balance from before the message: the balance at the start of the compute phase less
// `received`. A storage fee can make this value less than 0, so it is never below 0.
fun excessReserve(originalBalance: coins, received: coins): coins {
    return max(originalBalance - received, 0);
}

// Reserves the balance from before the message. Sends the rest to `payer` with
// ReturnExcessesBack. `received` is the TON of the message. The mode ignores errors, so a failed
// excess never fails the action.
fun returnExcess(payer: address, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val excess = createMessage({
        bounce: BounceMode.NoBounce,
        dest: payer,
        value: 0,
        body: ReturnExcessesBack { queryId: 0 },
    });
    excess.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
}

// Reserves the balance from before the message. Sends the rest to the jetton master with
// RequestWalletAddress for the table address (contracts/jetton.md, Wallet discovery, step 2). The
// jetton master pays its reply from this TON. A failed send fails the InitTable.
fun requestTableWallet(jettonMaster: address, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val request = createMessage({
        bounce: BounceMode.NoBounce,
        dest: jettonMaster,
        value: 0,
        body: RequestWalletAddress {
            queryId: 0,
            ownerAddress: contract.getAddress(),
            includeOwnerAddress: false,
        },
    });
    request.send(SEND_MODE_CARRY_ALL_BALANCE);
}

// Reserves the balance from before the message. Sends the rest to `lobby` with TableReady and no
// bounce (contracts/jetton.md, Wallet discovery, step 4). The lobby returns the excess to the
// opener, so the jetton master gets no message.
fun sendTableReady(lobby: address, tableIndex: uint64, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val ready = createMessage({
        bounce: BounceMode.NoBounce,
        dest: lobby,
        value: 0,
        body: TableReady { tableIndex: tableIndex },
    });
    ready.send(SEND_MODE_CARRY_ALL_BALANCE);
}

// Reserves the balance from before the message. Sends the rest to the table wallet with the
// AskToTransfer of contracts/jetton.md, Withdraw transfer, step 4. The player wallet returns the
// excess. A failed send fails the Withdraw.
fun sendWithdrawTransfer(
    tableWallet: address,
    queryId: uint64,
    player: address,
    amount: coins,
    received: coins,
) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val transfer = createMessage({
        bounce: BounceMode.Only256BitsOfBody,
        dest: tableWallet,
        value: 0,
        body: AskToTransfer {
            queryId: queryId,
            jettonAmount: amount,
            transferRecipient: player,
            sendExcessesTo: player,
            customPayload: null,
            forwardTonAmount: 0,
            forwardPayload: beginCell().storeBool(false).endCell().beginParse(), // inline, empty
        },
    });
    transfer.send(SEND_MODE_CARRY_ALL_BALANCE);
}
