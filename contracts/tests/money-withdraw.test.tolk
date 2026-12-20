import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/ledger"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

// The amount of a Withdraw: half the opening balance of a funded player.
const DEPOSIT = 5 * TEST_BLIND

// The AskToTransfer body of contracts/jetton.md, Withdraw transfer.
fun withdrawTransferBody(queryId: int, amount: int, to: address): cell {
    return AskToTransfer {
        queryId: queryId,
        jettonAmount: amount,
        transferRecipient: to,
        sendExcessesTo: to,
        customPayload: null,
        forwardTonAmount: 0,
        forwardPayload: emptyForwardPayload(),
    }.toCell();
}

get fun `test jetton#2 a Withdraw sends AskToTransfer to the table wallet with the fields of the withdraw transfer`() {
    val table = deployTestTable({});
    val walletBefore = jettonBalanceOf(player(1).address);
    val result = sendWithdraw(table, player(1).address, DEPOSIT);
    // The body comparison checks each field of the table of the withdraw transfer.
    expect(result).toHaveSuccessfulTx<AskToTransfer>({
        from: table.address,
        to: walletOf(table.address),
        bounce: true,
        body: withdrawTransferBody(0, DEPOSIT, player(1).address),
    });
    expectLedgerBalanced(table);
    expect(jettonBalanceOf(player(1).address)).toEqual(walletBefore + DEPOSIT);
    val record = table.getWithdrawsInFlight().mustGet(0);
    expect(record.player == player(1).address).toBeTrue();
    expect(record.amount).toEqual(DEPOSIT);
    expect(record.sentAt).toEqual(testing.getNow());
    expect(table.getLedger().withdrawnTotal).toEqual(DEPOSIT);
}

get fun `test jetton#2 a Withdraw before the table wallet is known fails with 1502`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    // No deposit can reach a table with no table wallet, so the Withdraw is of 0.
    val before = table.snapshot();
    val early = sendWithdraw(table, player(1).address, 0);
    expect(early).toHaveFailedTx({ to: table.address, exitCode: 1502 });
    expect(early).toNotHaveTx<AskToTransfer>({ from: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // After the table stores its table wallet, the same Withdraw succeeds, so the check is active.
    val reply = table.sendAny(
        minter.address,
        walletReplyBody(walletOf(table.address)),
        { value: grams("1"), bounce: true },
    );
    expect(reply).toHaveSuccessfulTx({ to: table.address });
    expect(sendWithdraw(table, player(1).address, 0)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
}

get fun `test jetton#2 a Withdraw from a sender outside the basechain fails with 1503`() {
    val table = deployTestTable({});
    val outside = testing.treasury("masterchain player", MASTERCHAIN);
    // The sender has no balance, so the Withdraw is of 0 and passes the balance check.
    val before = table.snapshot();
    val result = sendWithdraw(table, outside.address, 0);
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1503 });
    expect(result).toNotHaveTx<AskToTransfer>({ from: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // The same Withdraw from a basechain sender succeeds, so the check is active.
    expect(sendWithdraw(table, player(1).address, 0)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
}

get fun `test jetton#2 a Withdraw with 1 nanoton less than its minimum fails with 1100, changes nothing and sends no AskToTransfer`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val low = sendWithdraw(table, player(1).address, DEPOSIT, minTonWithdraw() - 1);
    expect(low).toHaveFailedTx({ to: table.address, exitCode: 1100 });
    expect(low).toNotHaveTx<AskToTransfer>({ from: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // With exactly the minimum, both steps complete: the jetton wallet of the player receives
    // the amount.
    val walletBefore = jettonBalanceOf(player(1).address);
    val exact = sendWithdraw(table, player(1).address, DEPOSIT, minTonWithdraw());
    expect(exact).toHaveSuccessfulTx({ to: table.address });
    expect(exact).toHaveSuccessfulTx<InternalTransferStep>({ to: walletOf(player(1).address) });
    expectLedgerBalanced(table);
    expect(jettonBalanceOf(player(1).address)).toEqual(walletBefore + DEPOSIT);
}

// The query ids of the withdraws in flight of `table`, the smallest first.
fun queryIdsInFlight(table: TestGameTable): array<int> {
    val records = table.getWithdrawsInFlight();
    var ids: array<int> = [];
    var r = records.findFirst();
    while (r.isFound) {
        ids.push(r.getKey());
        r = records.iterateNext(r);
    }
    return ids;
}

// Six Withdraws of one blind from player 1 at the current time: query ids 0 to 5.
fun sendSixWithdraws(table: TestGameTable) {
    var i = 0;
    while (i < 6) {
        val result = sendWithdraw(table, player(1).address, TEST_BLIND);
        expect(result).toHaveSuccessfulTx({ to: table.address });
        expectLedgerBalanced(table);
        i += 1;
    }
}

get fun `test jetton#2 each Withdraw removes up to 4 withdraws in flight older than the bounce window`() {
    val table = deployTestTable({});
    val start = testing.getNow();
    sendSixWithdraws(table);
    testing.setNow(start + WITHDRAW_BOUNCE_WINDOW + 1);
    val result = sendWithdraw(table, player(2).address, TEST_BLIND);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    // The 4 oldest records go. Two old records and the new record stay.
    expect(queryIdsInFlight(table)).toEqual([4, 5, 6]);
    expect(table.getWithdrawsInFlight().mustGet(6).player == player(2).address).toBeTrue();
    // The removal stops at the first record inside the window: the next Withdraw removes
    // only the last two old records.
    expect(
        sendWithdraw(table, player(2).address, TEST_BLIND),
    ).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(queryIdsInFlight(table)).toEqual([6, 7]);
    // A removal changes no total: each withdraw in flight counts as withdrawn.
    expect(table.getLedger().withdrawnTotal).toEqual(8 * TEST_BLIND);
}

get fun `test jetton#2 a Withdraw keeps each withdraw in flight that is exactly as old as the bounce window`() {
    val table = deployTestTable({});
    val start = testing.getNow();
    sendSixWithdraws(table);
    testing.setNow(start + WITHDRAW_BOUNCE_WINDOW);
    expect(
        sendWithdraw(table, player(2).address, TEST_BLIND),
    ).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(queryIdsInFlight(table)).toEqual(
        [
            0,
            1,
            2,
            3,
            4,
            5,
            6,
        ],
    );
}

get fun `test table#2 a Withdraw sends WithdrawSent and BalanceChanged`() {
    val table = deployTestTable({});
    val before = table.getBalance(player(1).address);
    val result = sendWithdraw(table, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val sent = expectEvent<WithdrawSent>(result, table.address);
    expect(sent.player == player(1).address).toBeTrue();
    expect(sent.amount).toEqual(DEPOSIT);
    expect(sent.queryId).toEqual(0);
    val changed = expectEvent<BalanceChanged>(result, table.address);
    expect(changed.player == player(1).address).toBeTrue();
    expect(changed.balance).toEqual(before - DEPOSIT);
    expect(changed.reason == BalanceChangedReason.Withdraw).toBeTrue();
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<WithdrawSent>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
        ],
    );
}

// The bounce of `sent` from the table wallet of `table`.
fun bounceFromTableWallet<T>(table: T, sent: cell): SendResultList {
    return deliverBounce(table, walletOf(table.address), bouncedBodyOf(sent));
}

// Player 1 withdraws DEPOSIT and the table wallet bounces it. Each step keeps the ledger equation.
fun expectBounceReturns<T>(table: T) {
    val opening = table.getBalance(player(1).address);
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(DEPOSIT);
    val result = bounceFromTableWallet(table, sent);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(opening);
    expect(table.getLedger().withdrawnTotal).toEqual(0);
    expect(table.getWithdrawsInFlight().exists(0)).toBeFalse();
}

get fun `test jetton#2 money#2 a bounced AskToTransfer from the table wallet returns the amount to the balance and lowers withdrawnTotal`() {
    expectBounceReturns(deployTestTable({}));
    expectBounceReturns(deployGameTable({}, TEST_SEED));
}

get fun `test table#2 a bounced AskToTransfer sends WithdrawReturned and BalanceChanged`() {
    val table = deployTestTable({});
    val opening = table.getBalance(player(1).address);
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    val result = bounceFromTableWallet(table, sent);
    expectLedgerBalanced(table);
    val returned = expectEvent<WithdrawReturned>(result, table.address);
    expect(returned.player == player(1).address).toBeTrue();
    expect(returned.amount).toEqual(DEPOSIT);
    expect(returned.queryId).toEqual(0);
    val changed = expectEvent<BalanceChanged>(result, table.address);
    expect(changed.player == player(1).address).toBeTrue();
    expect(changed.balance).toEqual(opening);
    expect(changed.reason == BalanceChangedReason.WithdrawReturned).toBeTrue();
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<WithdrawReturned>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
        ],
    );
}

// `result` succeeds, and `table` is the same as `before`.
fun expectBounceIgnored(table: TestGameTable, result: SendResultList, before: TableSnapshot) {
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(eventIdsOf(result, table.address)).toBeEmpty();
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
}

get fun `test jetton#2 a bounced AskToTransfer from a sender that is not the table wallet changes nothing`() {
    val table = deployTestTable({});
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    val before = table.snapshot();
    val otherWallet = walletOf(player(1).address);
    expectBounceIgnored(table, deliverBounce(table, otherWallet, bouncedBodyOf(sent)), before);
    // The same bounce from the table wallet returns the amount, so the check is active.
    expect(bounceFromTableWallet(table, sent)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(0);
}

get fun `test jetton#2 a bounce with an unknown query id changes nothing`() {
    val table = deployTestTable({});
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    val before = table.snapshot();
    val unknown = withdrawTransferBody(7, DEPOSIT, player(1).address);
    expectBounceIgnored(table, bounceFromTableWallet(table, unknown), before);
    // The bounce with the query id of the withdraw in flight returns the amount.
    expect(bounceFromTableWallet(table, sent)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(0);
}

get fun `test jetton#2 a bounce of a different opcode from the table wallet changes nothing`() {
    val table = deployTestTable({});
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    val before = table.snapshot();
    // The same layout as the AskToTransfer: an opcode, query id 0 and the amount.
    val burn = AskToBurn {
        queryId: 0,
        jettonAmount: DEPOSIT,
        sendExcessesTo: player(1).address,
        customPayload: null,
    }.toCell();
    expectBounceIgnored(table, bounceFromTableWallet(table, burn), before);
    expect(bounceFromTableWallet(table, sent)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(0);
}

get fun `test jetton#2 a bounce too short to hold an opcode and a query id changes nothing`() {
    val table = deployTestTable({});
    val sent = withdrawUndelivered(table, player(1).address, DEPOSIT);
    val before = table.snapshot();
    // The opcode of AskToTransfer and 63 bits of query id 0.
    val short = beginCell().storeSlice(sent.beginParse().getFirstBits(32 + 63)).endCell();
    expectBounceIgnored(table, bounceFromTableWallet(table, short), before);
    expect(bounceFromTableWallet(table, sent)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(0);
}

get fun `test jetton#2 a bounce after its withdraw in flight was removed changes nothing`() {
    val table = deployTestTable({});
    val start = testing.getNow();
    val stale = withdrawUndelivered(table, player(1).address, DEPOSIT);
    testing.setNow(start + WITHDRAW_BOUNCE_WINDOW + 1);
    // The next Withdraw removes the record of query id 0.
    val fresh = withdrawUndelivered(table, player(2).address, DEPOSIT);
    expectLedgerBalanced(table);
    expect(queryIdsInFlight(table)).toEqual([1]);
    val before = table.snapshot();
    expectBounceIgnored(table, bounceFromTableWallet(table, stale), before);
    // The bounce of the record that stays returns its amount.
    expect(bounceFromTableWallet(table, fresh)).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().withdrawnTotal).toEqual(DEPOSIT);
    expect(queryIdsInFlight(table)).toBeEmpty();
}

get fun `test jetton#2 a bounce to a table with no table wallet changes nothing`() {
    val table = deployTableWithNoWallet();
    val before = table.snapshot();
    val body = bouncedBodyOf(withdrawTransferBody(0, DEPOSIT, player(1).address));
    expectBounceIgnored(table, deliverBounce(table, walletOf(table.address), body), before);
}
