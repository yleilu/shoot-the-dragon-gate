import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/table-setup"

// The table wallet that the jetton master gives for `table`.
fun walletOf(table: address): address {
    return jettonMinter().getWalletAddress(table);
}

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

get fun `test jetton#1 an InitTable after the table wallet is set fails with 1602 and changes nothing`() {
    val table = deployTestTable({});
    val before = table.snapshot();
    val body = InitTable {}.toCell();
    val result = table.sendAny(player(1).address, body, { value: grams("1"), bounce: true });
    expect(result).toHaveFailedTx({ from: player(1).address, to: table.address, exitCode: 1602 });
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
    // A new InitTable asks again, and the reply sets the table wallet.
    val retry = table.sendAny(
        player(1).address,
        InitTable {}.toCell(),
        { value: grams("1"), bounce: true },
    );
    expect(retry).toHaveSuccessfulTx<ResponseWalletAddress>({ to: table.address });
    expect(table.getTableWallet()! == walletOf(table.address)).toBeTrue();
}

get fun `test table#2 the table sends TableWalletSet when it stores the table wallet`() {
    deployJetton();
    val table = newTestTable({});
    val result = sendDeployWithInit(table.stateInit!);
    val event = expectEvent<TableWalletSet>(result, table.address);
    expect(event.wallet == walletOf(table.address)).toBeTrue();
    expect(event.wallet == table.getTableWallet()!).toBeTrue();
}
