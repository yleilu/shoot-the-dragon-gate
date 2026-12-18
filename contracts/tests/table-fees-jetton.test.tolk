// table#3 for the messages of the wallet discovery (contracts/jetton.md, Wallet discovery).
// ResponseWalletAddress and a transfer notification have no TON check, so no 1-nanoton test.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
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
    expectTonFloor(table, player(1).address, InitTable {}.toCell(), MIN_TON_INIT_TABLE);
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
        InitTable {}.toCell(),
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

get fun `test table#3 an accepted InitTable sends its remaining TON with one RequestWalletAddress and no ReturnExcessesBack to the payer`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(
        player(1).address,
        InitTable {}.toCell(),
        { value: MIN_TON_INIT_TABLE + grams("1"), bounce: true },
    );
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(result).toHaveSuccessfulTx<RequestWalletAddress>({
        from: table.address,
        to: minter.address,
        value: carriesTheExtraTon,
    });
    expect(result).toNotHaveTx<ReturnExcessesBack>({ from: table.address, to: player(1).address });
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

// The jetton master has no handler for ReturnExcessesBack, so its transaction fails. The message
// has no bounce, so the jetton master keeps the TON.
get fun `test table#3 an accepted ResponseWalletAddress returns the excess to the jetton master`() {
    val table = deployTableWithNoWallet();
    val minter = jettonMinter();
    val body = walletReplyBody(minter.getWalletAddress(table.address));
    val balanceBefore = testing.getAccountBalance(table.address);
    val result = table.sendAny(minter.address, body, { value: grams("1"), bounce: false });
    expect(result).toHaveSuccessfulTx({ to: table.address });
    expect(result).toHaveTx<ReturnExcessesBack>({
        from: table.address,
        to: minter.address,
        bounce: false,
        value: carriesMostOfTheTon,
    });
    val balanceAfter = testing.getAccountBalance(table.address);
    expect(balanceAfter + storageFeeOf(result, table.address) >= balanceBefore).toBeTrue();
}

get fun `test table#3 the excess reserve is the TON balance from before the message, and 0 when a storage fee took more`() {
    expect(excessReserve(ton("1.5"), ton("0.5"))).toEqual(ton("1"));
    expect(excessReserve(ton("0.5"), ton("0.5"))).toEqual(0);
    // A storage fee above the old balance leaves less than the received TON. A reserve below 0
    // would throw in RAWRESERVE.
    expect(excessReserve(ton("0.4"), ton("0.5"))).toEqual(0);
}
