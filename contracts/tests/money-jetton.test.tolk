import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/ledger"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

const DEPOSIT = 5 * TEST_BLIND

get fun `test jetton#1 a deposit of X adds X to the balance of the sender and to acceptedTotal`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val result = deposit(table, minter, player(1), DEPOSIT);
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({
        from: walletOf(table.address),
        to: table.address,
    });
    expect(result).toHaveSuccessfulTx<ReturnExcessesBack>({
        from: table.address,
        to: player(1).address,
    });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(DEPOSIT);
    expect(table.getLedger().acceptedTotal).toEqual(DEPOSIT);
}

get fun `test jetton#1 a notification from a wallet of the same jetton that a different owner holds fails with 1600 and changes nothing`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val body = TransferNotificationForRecipient {
        queryId: 0,
        jettonAmount: DEPOSIT,
        transferInitiator: player(1).address,
        forwardPayload: emptyForwardPayload(),
    }.toCell();
    val before = table.snapshot();
    val otherWallet = walletOf(player(2).address);
    val result = table.sendAny(otherWallet, body, { value: grams("1"), bounce: false });
    expect(result).toHaveFailedTx({ from: otherWallet, to: table.address, exitCode: 1600 });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // The same notification from the table wallet adds the amount, so the check is active.
    val accepted = table.sendAny(
        walletOf(table.address),
        body,
        { value: grams("1"), bounce: false },
    );
    expect(accepted).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getLedger().acceptedTotal).toEqual(DEPOSIT);
}

get fun `test jetton#1 a transfer with a forward TON amount of 0 changes no balance and no total, and the table wallet balance increases`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val before = table.snapshot();
    val walletBefore = jettonBalanceOf(table.address);
    val result = sendJettons(
        minter,
        player(1),
        table.address,
        DEPOSIT,
        0,
        emptyForwardPayload(),
    );
    expect(result).toHaveSuccessfulTx<InternalTransferStep>({ to: walletOf(table.address) });
    expect(result).toNotHaveTx({ to: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    expect(jettonBalanceOf(table.address)).toEqual(walletBefore + DEPOSIT);
}

get fun `test jetton#1 a mint to the table changes no balance and no total and sends StrayJettons`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    val before = table.snapshot();
    val result = mintTo(minter, table.address, DEPOSIT);
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    expect(expectEvent<StrayJettons>(result, table.address).amount).toEqual(DEPOSIT);
    expect(eventsOf<DepositAccepted>(result, table.address)).toBeEmpty();
    expect(jettonBalanceOf(table.address)).toEqual(DEPOSIT);
}

get fun `test jetton#1 a forward payload with the address of a different player credits only the transfer initiator`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val payload = beginCell()
        .storeUint(0, 1)
        .storeAddress(player(2).address)
        .endCell()
        .beginParse();
    val result = sendJettons(
        minter,
        player(1),
        table.address,
        DEPOSIT,
        DEPOSIT_FORWARD_TON,
        payload,
    );
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(DEPOSIT);
    expect(table.getBalance(player(2).address)).toEqual(0);
}

get fun `test jetton#1 a notification before the table wallet is known fails with 1600 and changes nothing`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    mintTo(minter, player(1).address, 2 * DEPOSIT);
    expectLedgerBalanced(table);
    val opening = table.getBalance(player(1).address);
    val before = table.snapshot();
    val early = deposit(table, minter, player(1), DEPOSIT);
    expect(early).toHaveFailedTx({ to: table.address, exitCode: 1600 });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // The jettons stay stray in the table wallet.
    expect(jettonBalanceOf(table.address)).toEqual(DEPOSIT);
    // After the table stores its table wallet, a deposit adds the amount, so the check is active.
    val reply = table.sendAny(
        minter.address,
        walletReplyBody(walletOf(table.address)),
        { value: grams("1"), bounce: true },
    );
    expect(reply).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val later = deposit(table, minter, player(1), DEPOSIT);
    expect(later).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(opening + DEPOSIT);
}

get fun `test jetton#1 a deposit to a table whose TON balance is below the storage fee due credits the player`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    // Move the time forward until the storage fee due is above the TON balance of the table.
    val tonBalance = testing.getAccountBalance(table.address);
    var seconds = 86400;
    while (testing.getAccountStorageFee(table.address, seconds)! <= tonBalance) {
        seconds *= 2;
    }
    // The forward TON of the notification still pays the fee, so the account stays active.
    expect(testing.getAccountStorageFee(table.address, seconds)! < DEPOSIT_FORWARD_TON).toBeTrue();
    testing.setNow(testing.getNow() + seconds);
    val result = deposit(table, minter, player(1), DEPOSIT);
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expect(storageFeeOf(result, table.address) > tonBalance).toBeTrue();
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(DEPOSIT);
}

get fun `test table#2 an accepted deposit sends DepositAccepted and BalanceChanged`() {
    val table = deployTestTable({});
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val before = table.getBalance(player(1).address);
    val result = deposit(table, minter, player(1), DEPOSIT);
    expectLedgerBalanced(table);
    val accepted = expectEvent<DepositAccepted>(result, table.address);
    expect(accepted.player == player(1).address).toBeTrue();
    expect(accepted.amount).toEqual(DEPOSIT);
    val changed = expectEvent<BalanceChanged>(result, table.address);
    expect(changed.player == player(1).address).toBeTrue();
    expect(changed.balance).toEqual(before + DEPOSIT);
    expect(changed.reason == BalanceChangedReason.Deposit).toBeTrue();
    expect(eventIdsOf(result, table.address)).toEqual(
        [
            reflect.serializationPrefixOf<DepositAccepted>().0,
            reflect.serializationPrefixOf<BalanceChanged>().0,
        ],
    );
}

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
    val low = sendWithdraw(table, player(1).address, DEPOSIT, MIN_TON_WITHDRAW - 1);
    expect(low).toHaveFailedTx({ to: table.address, exitCode: 1100 });
    expect(low).toNotHaveTx<AskToTransfer>({ from: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // With exactly the minimum, both steps complete: the jetton wallet of the player receives
    // the amount.
    val walletBefore = jettonBalanceOf(player(1).address);
    val exact = sendWithdraw(table, player(1).address, DEPOSIT, MIN_TON_WITHDRAW);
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
