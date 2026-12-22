import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/ledger"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/fees-management"
import "@jetton/contracts/messages"
import "@tests/helpers/fee-setup"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

get fun `test jetton#1 after the deploy get_table_wallet returns the wallet that the jetton master gives for the table`() {
    val test = deployTestTable({});
    expect(test.getTableWallet()! == walletOf(test.address)).toBeTrue();
    val game = deployGameTable({}, TEST_SEED);
    expect(game.getTableWallet()! == walletOf(game.address)).toBeTrue();
}

get fun `test jetton#1 a ResponseWalletAddress from a sender that is not the jetton master fails with 1601 and changes nothing`() {
    val table = deployTableWithNoWallet();
    val body = walletReplyBody(walletOf(table.address));
    val before = table.snapshot();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ from: player(1).address, to: table.address, exitCode: 1601 });
    expect(table.snapshot()).toEqual(before);
    // The same reply from the jetton master sets the table wallet.
    val reply = table.sendAny(jettonMinter().address, body, { value: grams("1"), bounce: true });
    expect(reply).toHaveSuccessfulTx({ to: table.address });
    expect(table.getTableWallet()! == walletOf(table.address)).toBeTrue();
}

get fun `test jetton#1 a second ResponseWalletAddress from the jetton master fails with 1602 and changes nothing`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val body = walletReplyBody(player(1).address);
    val result = table.sendAny(jettonMinter().address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1602 });
    expect(table.snapshot()).toEqual(before);
}

get fun `test jetton#1 an InitTable after the table wallet is set fails with 1009 and changes nothing`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val result = sendInitTable(table, testLobby().address, TableOptions {}.config(), grams("1"));
    expect(result).toHaveFailedTx({ from: testLobby().address, to: table.address, exitCode: 1009 });
    expect(result).toNotHaveTx<RequestWalletAddress>({ from: table.address });
    expect(table.snapshot()).toEqual(before);
}

get fun `test jetton#1 a ResponseWalletAddress with no wallet address sets nothing`() {
    val table = deployTableWithNoWallet();
    val before = table.snapshot();
    val reply = table.sendAny(
        jettonMinter().address,
        walletReplyBody(null),
        { value: grams("1"), bounce: true },
    );
    expect(reply).toHaveSuccessfulTx({ to: table.address });
    expect(eventsOf<TableWalletSet>(reply, table.address)).toBeEmpty();
    expect(table.snapshot()).toEqual(before);
    // The wallet discovery has no retry: a new InitTable fails with 1009.
    val retry = sendInitTable(table, testLobby().address, TableOptions {}.config(), grams("1"));
    expect(retry).toHaveFailedTx({ to: table.address, exitCode: 1009 });
    expect(table.getTableWallet() == null).toBeTrue();
    // Positive: a reply with a wallet address sets the table wallet.
    val setting = table.sendAny(
        jettonMinter().address,
        walletReplyBody(walletOf(table.address)),
        { value: grams("1"), bounce: true },
    );
    expect(setting).toHaveSuccessfulTx({ to: table.address });
    expect(table.getTableWallet()! == walletOf(table.address)).toBeTrue();
}

const V010: Version = {
    major: 0,
    minor: 1,
    patch: 0,
}

fun tableReadyOpcode(): int {
    return reflect.serializationPrefixOf<TableReady>().0;
}

get fun `test jetton#1 after a deploy through the lobby the table sends one TableReady in the transaction that stores the table wallet`() {
    val lobby = deployLobby(V010);
    val result = openTable(lobby, opener(), validParams(), grams("1"));
    val table = openedTable(lobby, 0);
    val store = stepOf<ResponseWalletAddress>(result, table.address);
    expect(eventsOf<TableWalletSet>(store, table.address).size()).toEqual(1);
    expect(
        internalMessageCount(store, table.address, lobby.address, tableReadyOpcode()),
    ).toEqual(1);
    expect(
        internalMessageCount(result, table.address, lobby.address, tableReadyOpcode()),
    ).toEqual(1);
    expect(table.getTableWallet()! == walletOf(table.address)).toBeTrue();
}

// The wallet reply step of `table` in `result` sends one message: a TableReady with the table
// index of the origin to `lobby`. It sends no message to the jetton master and no
// ReturnExcessesBack.
fun expectReplySendsOnlyTableReady(result: SendResultList, table: address, lobby: address) {
    val store = stepOf<ResponseWalletAddress>(result, table);
    expect(internalMessageCount(store, table, lobby, tableReadyOpcode())).toEqual(1);
    expect(internalMessageCount(store, table, lobby, null)).toEqual(1);
    expect(internalMessageCount(store, table, jettonMinter().address, null)).toEqual(0);
    expect(excessReturnCount(store, table, lobby)).toEqual(0);
    expect(excessReturnCount(store, table, opener().address)).toEqual(0);
    val ready = result.findTransaction<TableReady>({ from: table, to: lobby })!;
    expect(ready.loadBody<TableReady>().tableIndex).toEqual(0);
}

get fun `test table#3 the wallet reply sends one TableReady to the lobby of the origin with no message to the jetton master and no ReturnExcessesBack`() {
    val lobby = deployLobby(V010);
    val opened = openTable(lobby, opener(), validParams(), grams("1"));
    expectReplySendsOnlyTableReady(opened, openedTable(lobby, 0).address, lobby.address);
    // A direct deploy whose origin names the test lobby.
    val table = newTestTable({});
    val direct = sendDeployWithInit(table.stateInit!, TableOptions {}.config());
    expectReplySendsOnlyTableReady(direct, table.address, testLobby().address);
}

get fun `test table#2 the table sends TableWalletSet when it stores the table wallet`() {
    deployJetton();
    val table = newTestTable({});
    val result = sendDeployWithInit(table.stateInit!, TableOptions {}.config());
    val event = expectEvent<TableWalletSet>(result, table.address);
    expect(event.wallet == walletOf(table.address)).toBeTrue();
    expect(event.wallet == table.getTableWallet()!).toBeTrue();
}

// The worst path of a deposit: the notification adds a new entry to a balance map with 10 entries.
get fun `test jetton#1 DEPOSIT_FORWARD_TON covers the notification handler of a deposit that adds a new balance`() {
    val table = deployTestTable({});
    val minter = jettonMinter();
    val newcomer = player(11);
    expect(table.getBalance(newcomer.address)).toEqual(0);
    mintTo(minter, newcomer.address, TEST_BLIND);
    val result = deposit(table, minter, newcomer, TEST_BLIND);
    val handler = result.findTransaction<TransferNotificationForRecipient>({ to: table.address })!;
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expect(table.getBalance(newcomer.address)).toEqual(TEST_BLIND);
    expect(DEPOSIT_FORWARD_TON >= stepFeesOf(handler)).toBeTrue();
}

// No count bounds the withdraws in flight of the bounce window, so the gas test uses a table that
// holds this count of fresh withdraws in flight. A map step costs more gas for a deeper map.
const WORST_WITHDRAWS_IN_FLIGHT = 256

// The worst path of a Withdraw, with 256 withdraws in flight: it removes 4 withdraws in flight
// older than the bounce window and adds one to a map of 256 entries.
get fun `test jetton#2 the gas of the Withdraw handler with 256 withdraws in flight, the table wallet step and the receiver wallet step are each at most their constant`() {
    val table = deployTestTable({});
    val start = testing.getNow();
    repeat (4) {
        val old = sendWithdraw(table, player(1).address, TEST_BLIND);
        expect(old).toHaveSuccessfulTx({ to: table.address });
    }
    testing.setNow(start + WITHDRAW_BOUNCE_WINDOW / 2);
    var index = 0;
    while (index < WORST_WITHDRAWS_IN_FLIGHT) {
        withdrawUndelivered(table, player(1).address, 1);
        index += 1;
    }
    testing.setNow(start + WITHDRAW_BOUNCE_WINDOW + 1);
    val walletBefore = jettonBalanceOf(player(1).address);
    val result = sendWithdraw(table, player(1).address, TEST_BLIND, minTonWithdraw());
    val handler = result.findTransaction<Withdraw>({ to: table.address })!;
    val tableWalletStep = result.findTransaction<AskToTransfer>({ to: walletOf(table.address) })!;
    val receiverStep = result.findTransaction<InternalTransferStep>({
        to: walletOf(player(1).address),
    })!;
    expect(result).toHaveSuccessfulTx<InternalTransferStep>({ to: walletOf(player(1).address) });
    // The Withdraw removed the 4 old records, and both jetton steps completed.
    expect(table.getWithdrawsInFlight().exists(3)).toBeFalse();
    expect(table.getWithdrawsInFlight().exists(4)).toBeTrue();
    expect(table.getWithdrawsInFlight().exists(WORST_WITHDRAWS_IN_FLIGHT + 4)).toBeTrue();
    expect(jettonBalanceOf(player(1).address)).toEqual(walletBefore + TEST_BLIND);
    // The table wallet throws NotEnoughGas at or below calcMinimalTransferAmount (contracts/jetton.md,
    // Withdraw TON). The forward fees of the handler include the forward fee of AskToTransfer.
    val info = tableWalletStep.loadInMsg<AskToTransfer>().info;
    if (info is TlbInternalMessage) {
        val floor = calcMinimalTransferAmount(0, forwardFeesOf(handler));
        expect(info.value.grams > floor).toBeTrue();
    } else {
        expect(info is TlbInternalMessage).toBeTrue();
    }
    expect(handler.getUsedGas() <= GAS_WITHDRAW).toBeTrue();
    expect(tableWalletStep.getUsedGas() <= GAS_TABLE_WALLET_STEP).toBeTrue();
    expect(receiverStep.getUsedGas() <= GAS_RECEIVER_WALLET_STEP).toBeTrue();
    // Out message 2 of the handler is AskToTransfer, after the events WithdrawSent and
    // BalanceChanged.
    expectMessageSizeAtMost(handler, 2, ASK_TO_TRANSFER_BITS, ASK_TO_TRANSFER_CELLS);
    expectMessageSizeAtMost(tableWalletStep, 0, INTERNAL_TRANSFER_BITS, INTERNAL_TRANSFER_CELLS);
    val bound = stepFeesOf(handler) + stepFeesOf(tableWalletStep) + gasFeeOf(receiverStep);
    expect(minTonWithdraw() >= bound).toBeTrue();
}
