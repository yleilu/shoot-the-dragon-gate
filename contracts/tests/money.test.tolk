import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/getters"
import "@contracts/table-messages"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

const DEPOSIT = 5 * TEST_BLIND

// A notification body of `amount` with `initiator` as the transfer initiator.
fun notificationBody(amount: int, initiator: address?): cell {
    return TransferNotificationForRecipient {
        queryId: 0,
        jettonAmount: amount,
        transferInitiator: initiator,
        forwardPayload: emptyForwardPayload(),
    }.toCell();
}

get fun `test money#1 a deposit of X through a TEP-74 transfer adds X to the balance of the sender`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    expectLedgerBalanced(table);
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val result = deposit(table, minter, player(1), DEPOSIT);
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(DEPOSIT);
}

get fun `test money#1 a seated player can deposit`() {
    val table = deployTestTable({});
    val minter = jettonMinter();
    val join = table.sendAny(
        player(1).address,
        Join {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(join).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val before = table.getBalance(player(1).address);
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val result = deposit(table, minter, player(1), DEPOSIT);
    expect(result).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(before + DEPOSIT);
    expect(table.getSeats().exists(1)).toBeTrue();
}

get fun `test money#1 a notification that does not come from the table wallet adds nothing to a balance`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val body = notificationBody(DEPOSIT, player(1).address);
    val before = table.snapshot();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ to: table.address, exitCode: 1600 });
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
    expect(table.getBalance(player(1).address)).toEqual(DEPOSIT);
}

get fun `test money#1 a jetton transfer to the table wallet with no accepted deposit changes no balance and not the pot`() {
    val table = deployTestTable({ fundedPlayers: 0 });
    val minter = jettonMinter();
    mintTo(minter, player(1).address, DEPOSIT);
    expectLedgerBalanced(table);
    val before = table.snapshot();
    // A transfer with a forward TON amount of 0 sends no notification.
    sendJettons(
        minter,
        player(1),
        table.address,
        DEPOSIT,
        0,
        emptyForwardPayload(),
    );
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // A mint to the table sends a notification with no transfer initiator.
    val mint = mintTo(minter, table.address, DEPOSIT);
    expect(mint).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: table.address });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    expect(jettonBalanceOf(table.address)).toEqual(2 * DEPOSIT);
}

get fun `test money#2 a Withdraw from a seated player fails with 1500 and changes nothing`() {
    val table = deployTestTable({});
    val join = table.sendAny(
        player(1).address,
        Join {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(join).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val balance = table.getBalance(player(1).address);
    val before = table.snapshot();
    val seated = sendWithdraw(table, player(1).address, balance);
    expect(seated).toHaveFailedTx({ to: table.address, exitCode: 1500 });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // After a Leave, the same Withdraw succeeds, so the check is active.
    val leave = table.sendAny(
        player(1).address,
        Leave {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(leave).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(
        sendWithdraw(table, player(1).address, balance),
    ).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(0);
}

get fun `test money#2 after a Leave a Withdraw of the full balance sends it to the jetton wallet of the player and the balance becomes 0`() {
    val table = deployTestTable({});
    val join = table.sendAny(
        player(1).address,
        Join {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(join).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val leave = table.sendAny(
        player(1).address,
        Leave {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(leave).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val balance = table.getBalance(player(1).address);
    val walletBefore = jettonBalanceOf(player(1).address);
    val result = sendWithdraw(table, player(1).address, balance);
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(result).toHaveSuccessfulTx<InternalTransferStep>({ to: walletOf(player(1).address) });
    expectLedgerBalanced(table);
    expect(table.getBalance(player(1).address)).toEqual(0);
    expect(table.getBalances().exists(player(1).address)).toBeFalse();
    expect(jettonBalanceOf(player(1).address)).toEqual(walletBefore + balance);
}

get fun `test money#2 a Withdraw of more than the balance fails with 1501 and changes nothing`() {
    val table = deployTestTable({});
    val balance = table.getBalance(player(1).address);
    val before = table.snapshot();
    val above = sendWithdraw(table, player(1).address, balance + 1);
    expect(above).toHaveFailedTx({ to: table.address, exitCode: 1501 });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
    // A Withdraw of exactly the balance succeeds, so the check is active.
    expect(
        sendWithdraw(table, player(1).address, balance),
    ).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
}

get fun `test money#2 a second Withdraw after a full Withdraw fails with 1501`() {
    val table = deployTestTable({});
    val balance = table.getBalance(player(1).address);
    expect(
        sendWithdraw(table, player(1).address, balance),
    ).toHaveSuccessfulTx({ to: table.address });
    expectLedgerBalanced(table);
    val before = table.snapshot();
    val second = sendWithdraw(table, player(1).address, balance);
    expect(second).toHaveFailedTx({ to: table.address, exitCode: 1501 });
    expect(table.snapshot()).toEqual(before);
    expectLedgerBalanced(table);
}
