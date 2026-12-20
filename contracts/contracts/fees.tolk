// The minimum TON of each message and the excess return (contracts/table.md, Gas and fees).
import "@stdlib/gas-payments"
import "@jetton/contracts/messages"
import "lobby-messages"
import "table-errors"
import "table-messages"

// Each minimum TON is the fee of its message times the safety factor 1.5. The fee is the gas fee
// of the gas constant at the gas prices of config parameter 21, plus the forward fee of each
// message of a later step at the prices of config parameter 25 and the gas fee of each later step.
// Each gas constant is the measured gas of the worst path, rounded up to 1000 gas. For a turn
// message, the measured gas is that of TestGameTable plus the gas of the random draws of GameTable.
// A gas test in the file of each comment checks each constant.

// worst path 505816 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1: 283816 on TestGameTable
// plus 12 random draws
const GAS_JOIN: int = 506000
// worst path 513452 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1: 291452 on TestGameTable
// plus 12 random draws
const GAS_LEAVE: int = 514000
// worst path 603113 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1: 362613 on TestGameTable
// plus 13 random draws
const GAS_SHOOT: int = 604000
// worst path 528576 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1: 306576 on TestGameTable
// plus 12 random draws
const GAS_PASS: int = 529000
// worst path 512896 gas (tests/table-fees-gas.test.tolk), Acton 1.2.1: 290896 on TestGameTable
// plus 12 random draws
const GAS_TIMEOUT: int = 513000
// worst path with 256 withdraws in flight: up to 57689 gas (tests/jetton.test.tolk), Acton 1.2.1
const GAS_WITHDRAW: int = 58000
// The init step of contracts/jetton.md, InitTable TON.
// worst path 25558 gas (tests/table-fees-jetton.test.tolk), Acton 1.2.1
const GAS_INIT_TABLE: int = 26000

// The gas of the later steps of an InitTable (contracts/jetton.md, InitTable TON).
// worst path 3380 gas (tests/table-fees-jetton.test.tolk), Acton 1.2.1
const GAS_MASTER_STEP: int = 4000
// worst path 19637 gas (tests/table-fees-jetton.test.tolk), Acton 1.2.1
const GAS_REPLY_STEP: int = 20000
// The ready step of the lobby. GameTable computes the InitTable minimum, so this constant of
// GameLobby is here.
// worst path with 256 pending opens: up to 16703 gas (tests/lobby.test.tolk), Acton 1.2.1
const GAS_READY_STEP: int = 17000

// The gas of the later steps of a Withdraw (contracts/jetton.md, Withdraw TON).
// worst path 6327 gas (tests/jetton.test.tolk), Acton 1.2.1
const GAS_TABLE_WALLET_STEP: int = 7000
// worst path 5380 gas (tests/jetton.test.tolk), Acton 1.2.1
const GAS_RECEIVER_WALLET_STEP: int = 6000

// The bits and the cells of each message of a later step, less the root cell of the message, as
// the forward fee counts them. A gas test measures each message.
const REQUEST_WALLET_BITS: int = 364
const REQUEST_WALLET_CELLS: int = 1
const RESPONSE_WALLET_BITS: int = 364
const RESPONSE_WALLET_CELLS: int = 1
const TABLE_WALLET_SET_BITS: int = 0
const TABLE_WALLET_SET_CELLS: int = 0
const TABLE_READY_BITS: int = 0
const TABLE_READY_CELLS: int = 0
const TABLE_OPENED_BITS: int = 694
const TABLE_OPENED_CELLS: int = 1
const ASK_TO_TRANSFER_BITS: int = 648
const ASK_TO_TRANSFER_CELLS: int = 1
const INTERNAL_TRANSFER_BITS: int = 6510
const INTERNAL_TRANSFER_CELLS: int = 12

// The fee times the safety factor 1.5, rounded up to 1 nanoton.
fun withSafetyFactor(fee: coins): coins {
    return mulDivCeil(fee, 3, 2);
}

// The gas fee of `gas` at the current gas prices of the basechain.
fun gasFee(gas: int): coins {
    return calculateGasFee(BASECHAIN, gas);
}

// The forward fee of a message with `bits` and `cells` at the current forward prices.
fun forwardFee(bits: int, cells: int): coins {
    return calculateForwardFee(BASECHAIN, bits, cells);
}

fun minTonJoin(): coins {
    return withSafetyFactor(gasFee(GAS_JOIN));
}

fun minTonLeave(): coins {
    return withSafetyFactor(gasFee(GAS_LEAVE));
}

fun minTonShoot(): coins {
    return withSafetyFactor(gasFee(GAS_SHOOT));
}

fun minTonPass(): coins {
    return withSafetyFactor(gasFee(GAS_PASS));
}

fun minTonTimeout(): coins {
    return withSafetyFactor(gasFee(GAS_TIMEOUT));
}

// The parts of contracts/jetton.md, Withdraw TON.
fun minTonWithdraw(): coins {
    val fee = gasFee(GAS_WITHDRAW) + forwardFee(ASK_TO_TRANSFER_BITS, ASK_TO_TRANSFER_CELLS) +
        gasFee(GAS_TABLE_WALLET_STEP) +
        forwardFee(INTERNAL_TRANSFER_BITS, INTERNAL_TRANSFER_CELLS) +
        gasFee(GAS_RECEIVER_WALLET_STEP);
    return withSafetyFactor(fee);
}

// The parts of contracts/jetton.md, InitTable TON.
fun minTonInitTable(): coins {
    val fee = gasFee(GAS_INIT_TABLE) + forwardFee(REQUEST_WALLET_BITS, REQUEST_WALLET_CELLS) +
        gasFee(GAS_MASTER_STEP) +
        forwardFee(RESPONSE_WALLET_BITS, RESPONSE_WALLET_CELLS) +
        gasFee(GAS_REPLY_STEP) +
        forwardFee(TABLE_WALLET_SET_BITS, TABLE_WALLET_SET_CELLS) +
        forwardFee(TABLE_READY_BITS, TABLE_READY_CELLS) +
        gasFee(GAS_READY_STEP) +
        forwardFee(TABLE_OPENED_BITS, TABLE_OPENED_CELLS);
    return withSafetyFactor(fee);
}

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
