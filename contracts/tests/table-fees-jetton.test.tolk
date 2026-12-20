import "@stdlib/gas-payments"
// table#3 for the messages of the wallet discovery (contracts/jetton.md, Wallet discovery).
// ResponseWalletAddress and a transfer notification have no TON check, so no 1-nanoton test.
import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/big_array"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/lobby-handlers"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/fee-setup"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/table-setup"

// The InitTable of the test lobby. The exact minimum completes the init step, the master step and
// the reply step, and the TableReady carries TON for the ready step of the lobby.
get fun `test jetton#1 an InitTable with 1 nanoton less than its minimum fails with 1100, and with exactly its minimum ends with TableReady that covers the ready step`() {
    val table = deployTableWithNoConfig();
    val minter = jettonMinter();
    val body = initTableBody(TableOptions {}.config());
    val before = table.snapshot();
    val low = table.sendAny(
        testLobby().address,
        body,
        { value: minTonInitTable() - 1, bounce: true },
    );
    expect(low).toHaveFailedTx({ to: table.address, exitCode: 1100 });
    expect(table.snapshot()).toEqual(before);
    val exact = table.sendAny(
        testLobby().address,
        body,
        { value: minTonInitTable(), bounce: true },
    );
    expect(exact).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    val ready = exact.findTransaction<TableReady>({ to: testLobby().address })!;
    val info = ready.loadInMsg<TableReady>().info;
    if (info is TlbInternalMessage) {
        val readyStep = calculateGasFee(BASECHAIN, GAS_READY_STEP) +
            calculateForwardFee(
                BASECHAIN,
                TABLE_OPENED_BITS,
                TABLE_OPENED_CELLS,
            );
        expect(info.value.grams >= readyStep).toBeTrue();
    } else {
        expect(info is TlbInternalMessage).toBeTrue();
    }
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
    val table = deployTableWithNoConfig();
    val minter = jettonMinter();
    val lobby = testLobby().address;
    val balanceBefore = testing.getAccountBalance(table.address);
    val init = createMessage({
        bounce: true,
        value: minTonInitTable() + grams("1"),
        dest: table.address,
        body: initTableBody(TableOptions {}.config()),
    });
    val step = testing.processSingleTraceStep(lobby, init);
    val result: SendResultList = BigArray<SendResult>.createFromArray([step]);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(internalMessageCount(result, table.address, minter.address, null)).toEqual(1);
    val request = step.outMessages.at<RequestWalletAddress>(0);
    expect(request.info.dest == minter.address).toBeTrue();
    expect(carriesTheExtraTon(request.info.value.grams)).toBeTrue();
    expect(excessReturnCount(result, table.address, lobby)).toEqual(0);
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

// The number of TableReady messages that `table` sent to the test lobby in `result`.
fun tableReadyCount(result: SendResultList, table: address): int {
    return internalMessageCount(
        result,
        table,
        testLobby().address,
        reflect.serializationPrefixOf<TableReady>().0,
    );
}

// A direct InitTable from the lobby of the origin. The ResponseWalletAddress of the jetton master
// sends its excess with TableReady to that lobby. The jetton master refuses ReturnExcessesBack,
// so the table sends it no message other than the RequestWalletAddress.
get fun `test table#3 a direct InitTable from the lobby of the origin gets one TableReady to that lobby with the TON of the wallet reply, and no message to the jetton master`() {
    val table = deployTableWithNoConfig();
    val minter = jettonMinter();
    val result = table.sendAny(
        testLobby().address,
        initTableBody(TableOptions {}.config()),
        { value: grams("1"), bounce: true },
    );
    expect(result).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(table.getTableWallet()! == minter.getWalletAddress(table.address)).toBeTrue();
    expect(tableReadyCount(result, table.address)).toEqual(1);
    expect(result).toHaveTx<TableReady>({
        from: table.address,
        to: testLobby().address,
        bounce: false,
        value: carriesMostOfTheTon,
    });
    expect(excessReturnCount(result, table.address, testLobby().address)).toEqual(0);
    expect(internalMessageCount(result, table.address, minter.address, null)).toEqual(1);
    expect(excessReturnCount(result, table.address, minter.address)).toEqual(0);
}

get fun `test table#3 an accepted ResponseWalletAddress keeps the TON balance of the table from before the message`() {
    val table = deployTableWithNoConfig();
    val minter = jettonMinter();
    sendInitTableUndelivered(table, testLobby().address);
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(tableReadyCount(result, table.address)).toEqual(1);
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

// The table accepts one InitTable only. So the second InitTable changes nothing, and the one
// wallet reply sends one TableReady with the table index of the origin.
get fun `test table#3 a second InitTable fails with 1009, and the one wallet reply sends one TableReady to the lobby of the origin`() {
    val table = deployTableWithNoConfig();
    val minter = jettonMinter();
    sendInitTableUndelivered(table, testLobby().address);
    val before = table.snapshot();
    val second = table.sendAny(
        testLobby().address,
        initTableBody(TableOptions {}.config()),
        { value: grams("1"), bounce: true },
    );
    expect(second).toHaveFailedTx({ to: table.address, exitCode: 1009 });
    expect(table.snapshot()).toEqual(before);
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val reply = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(reply).toHaveSuccessfulTx({ to: table.address });
    expect(tableReadyCount(reply, table.address)).toEqual(1);
    val ready = reply.findTransaction<TableReady>({ to: testLobby().address })!;
    expect(ready.loadBody<TableReady>().tableIndex).toEqual(0);
}

get fun `test table#3 the excess reserve is the TON balance from before the message, and 0 when a storage fee took more`() {
    expect(excessReserve(ton("1.5"), ton("0.5"))).toEqual(ton("1"));
    expect(excessReserve(ton("0.5"), ton("0.5"))).toEqual(0);
    // A storage fee above the old balance leaves less than the received TON. A reserve below 0
    // would throw in RAWRESERVE.
    expect(excessReserve(ton("0.4"), ton("0.5"))).toEqual(0);
}

// The gas fee of `tx` at the current gas prices, the flat price included.
fun gasFeeAtPrices(tx: TlbTransaction): coins {
    return calculateGasFee(BASECHAIN, tx.getUsedGas());
}

// An open through the lobby, so GameTable runs the init step and the reply step, the jetton
// master runs the master step and GameLobby runs the ready step (contracts/jetton.md, InitTable
// TON). Each message of a later step is not larger than its constants.
get fun `test jetton#1 the gas of the init step, the master step, the reply step and the ready step are each at most their constant, and the InitTable minimum covers their sum and the forward fees`() {
    val lobby = deployLobby({ major: 0, minor: 1, patch: 0 });
    val minter = jettonMinter();
    val result = openTable(lobby, opener(), validParams(), openMinimum());
    val table = openedTable(lobby, 0);
    expect(result).toHaveSuccessfulTx<TableReady>({ to: lobby.address });
    val init = result.findTransaction<InitTable>({ to: table.address })!;
    val master = result.findTransaction<RequestWalletAddress>({ to: minter.address })!;
    val reply = result.findTransaction<ResponseWalletAddress>({ to: table.address })!;
    val ready = result.findTransaction<TableReady>({ to: lobby.address })!;
    expect(init.getUsedGas() <= GAS_INIT_TABLE).toBeTrue();
    expect(master.getUsedGas() <= GAS_MASTER_STEP).toBeTrue();
    expect(reply.getUsedGas() <= GAS_REPLY_STEP).toBeTrue();
    expect(ready.getUsedGas() <= GAS_READY_STEP).toBeTrue();
    expectMessageSizeAtMost(init, 0, REQUEST_WALLET_BITS, REQUEST_WALLET_CELLS);
    expectMessageSizeAtMost(master, 0, RESPONSE_WALLET_BITS, RESPONSE_WALLET_CELLS);
    expectMessageSizeAtMost(reply, 0, TABLE_WALLET_SET_BITS, TABLE_WALLET_SET_CELLS);
    expectMessageSizeAtMost(reply, 1, TABLE_READY_BITS, TABLE_READY_CELLS);
    expectMessageSizeAtMost(ready, 0, TABLE_OPENED_BITS, TABLE_OPENED_CELLS);
    // The forward fee of TableOpened alone: the ReturnExcessesBack of the ready step pays its own.
    val opened = outMessageSize(ready, 0);
    val sum = gasFeeAtPrices(init) + forwardFeesOf(init) + gasFeeAtPrices(master) +
        forwardFeesOf(master) +
        gasFeeAtPrices(reply) +
        forwardFeesOf(reply) +
        gasFeeAtPrices(ready) +
        calculateForwardFee(BASECHAIN, opened.bits, opened.cells);
    expect(minTonInitTable() >= sum).toBeTrue();
}
