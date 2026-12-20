// table#3 for the messages of the wallet discovery (contracts/jetton.md, Wallet discovery).
// ResponseWalletAddress and a transfer notification have no TON check, so no 1-nanoton test.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/big_array"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/fee-setup"
import "@tests/helpers/table-setup"

get fun `test table#3 an InitTable with 1 nanoton less than its minimum fails with 1100 and changes nothing`() {
    val table = deployTableWithNoWallet();
    expectTonFloor(
        table,
        player(1).address,
        InitTable { sendExcessesTo: player(1).address }.toCell(),
        MIN_TON_INIT_TABLE,
    );
    // The exact minimum also pays the reply of the jetton master.
    expect(table.getTableWallet()! == jettonMinter().getWalletAddress(table.address)).toBeTrue();
}

// The wallet discovery: the InitTable, the reply of the jetton master and the ResponseWalletAddress
// of the table. The minimum pays the gas and the forward fees of all three.
get fun `test table#3 the minimum TON of InitTable covers the wallet discovery`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val result = table.sendAny(
        player(1).address,
        InitTable { sendExcessesTo: player(1).address }.toCell(),
        { value: MIN_TON_INIT_TABLE, bounce: true },
    );
    val request = result.findTransaction<InitTable>({ to: table.address })!;
    val reply = result.findTransaction<RequestWalletAddress>({ to: minter.address })!;
    val store = result.findTransaction<ResponseWalletAddress>({ to: table.address })!;
    expect(result).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    val bound = stepFeesOf(request) + stepFeesOf(reply) + stepFeesOf(store);
    expect(MIN_TON_INIT_TABLE >= bound).toBeTrue();
}

// More than 0.99 TON, so the excess of a reply with 1 TON passes.
fun carriesMostOfTheTon(value: coins): bool {
    return value > grams("0.99");
}

// More than the extra TON of the InitTable below, so only a message with the rest of the TON passes.
fun carriesTheExtraTon(value: coins): bool {
    return value > grams("1");
}

// One step: the InitTable transaction alone. The excess of the wallet reply is not part of it.
get fun `test table#3 an accepted InitTable sends its remaining TON with one RequestWalletAddress and no ReturnExcessesBack to the payer`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val balanceBefore = testing.getAccountBalance(table.address);
    val init = createMessage({
        bounce: true,
        value: MIN_TON_INIT_TABLE + grams("1"),
        dest: table.address,
        body: InitTable { sendExcessesTo: player(1).address },
    });
    val step = testing.processSingleTraceStep(player(1).address, init);
    val result: SendResultList = BigArray<SendResult>.createFromArray([step]);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(internalMessageCount(result, table.address, minter.address, null)).toEqual(1);
    val request = step.outMessages.at<RequestWalletAddress>(0);
    expect(request.info.dest == minter.address).toBeTrue();
    expect(carriesTheExtraTon(request.info.value.grams)).toBeTrue();
    expect(excessReturnCount(result, table.address, player(1).address)).toEqual(0);
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

// A direct InitTable from player 1 names player 2 in sendExcessesTo. The ResponseWalletAddress of
// the jetton master returns its excess to player 2. The jetton master refuses ReturnExcessesBack,
// so the table sends it no message other than the RequestWalletAddress.
get fun `test table#3 a direct InitTable with sendExcessesTo set to A returns the excess of the wallet reply to A and sends no message to the jetton master`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val payer = player(2).address;
    val result = table.sendAny(
        player(1).address,
        InitTable { sendExcessesTo: payer }.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(result).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    expect(excessReturnCount(result, table.address, payer)).toEqual(1);
    expect(result).toHaveTx<ReturnExcessesBack>({
        from: table.address,
        to: payer,
        bounce: false,
        value: carriesMostOfTheTon,
    });
    expect(excessReturnCount(result, table.address, player(1).address)).toEqual(0);
    expect(internalMessageCount(result, table.address, minter.address, null)).toEqual(1);
    expect(excessReturnCount(result, table.address, minter.address)).toEqual(0);
}

get fun `test table#3 an accepted ResponseWalletAddress keeps the TON balance of the table from before the message`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    sendInitTableUndelivered(table, player(1).address, player(2).address);
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(excessReturnCount(result, table.address, player(2).address)).toEqual(1);
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

// Each accepted InitTable writes initPayer again (contracts/table.md, Gas and fees). Two InitTable
// messages wait for a reply: the first reply returns its excess to the payer of the later one,
// and the second reply fails with 1602 WalletKnown.
get fun `test table#3 with two InitTable messages that wait for a reply the first reply returns the excess to the later payer and the second reply fails with 1602`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val earlier = player(3).address;
    val later = player(4).address;
    sendInitTableUndelivered(table, player(1).address, earlier);
    sendInitTableUndelivered(table, player(2).address, later);
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val first = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(first).toHaveSuccessfulTx({ to: table.address });
    expect(excessReturnCount(first, table.address, later)).toEqual(1);
    expect(excessReturnCount(first, table.address, earlier)).toEqual(0);
    val before = table.snapshot();
    val second = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(second).toHaveFailedTx({ to: table.address, exitCode: 1602 });
    expect(table.snapshot()).toEqual(before);
}

// With no accepted InitTable, initPayer is null. The reply has no payer, so its TON stays in the
// table and the table sends no message. Only a test can send such a reply: the jetton master
// replies to the sender of the RequestWalletAddress.
get fun `test table#3 a ResponseWalletAddress before any InitTable keeps its TON and sends no message`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val result = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    expect(result.size()).toEqual(1);
    expect(testing.getAccountBalance(table.address) > grams("0.99")).toBeTrue();
}

get fun `test table#3 the excess reserve is the TON balance from before the message, and 0 when a storage fee took more`() {
    expect(excessReserve(ton("1.5"), ton("0.5"))).toEqual(ton("1"));
    expect(excessReserve(ton("0.5"), ton("0.5"))).toEqual(0);
    // A storage fee above the old balance leaves less than the received TON. A reserve below 0
    // would throw in RAWRESERVE.
    expect(excessReserve(ton("0.4"), ton("0.5"))).toEqual(0);
}
