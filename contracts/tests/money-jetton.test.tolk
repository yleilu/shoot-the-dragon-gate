import "@stdlib/reflection"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/getters"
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
