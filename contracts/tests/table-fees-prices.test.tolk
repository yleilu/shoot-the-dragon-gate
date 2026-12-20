// table#3 and lobby#1: each minimum TON follows a change of the fee prices of the chain
// (contracts/table.md, Gas and fees, and contracts/lobby.md, Terms).
import "@stdlib/gas-payments"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/transaction"
import "@contracts/fees"
import "@contracts/getters"
import "@contracts/lobby-handlers"
import "@contracts/lobby-messages"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@contracts/test-cards"
import "@wrappers/GameLobby.gen"
import "@wrappers/TestGameTable.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/fee-config"
import "@tests/helpers/fee-setup"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

// The minimum after the price rise is more than the minimum before it. A message with the old
// minimum fails with 1100 and changes nothing. The same message with the new minimum passes.
// Returns the result of the message with the new minimum.
fun expectOldMinimumRefused(
    table: TestGameTable,
    from: address,
    body: cell,
    oldMinimum: coins,
    newMinimum: coins,
): SendResultList {
    expect(newMinimum > oldMinimum).toBeTrue();
    val before = table.snapshot();
    val low = table.sendAny(from, body, { value: oldMinimum, bounce: true });
    expect(low).toHaveFailedTx({ to: table.address, exitCode: 1100 });
    expect(table.snapshot()).toEqual(before);
    val exact = table.sendAny(from, body, { value: newMinimum, bounce: true });
    expect(exact).toHaveSuccessfulTx({ to: table.address });
    return exact;
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Join, and a Join with the old minimum fails with 1100`() {
    val old = minTonJoin();
    scaleFeePrices(2, 1);
    val table = deployTestTable({ minPlayers: 3 });
    expectOldMinimumRefused(table, player(1).address, joinBody(), old, minTonJoin());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Leave, and a Leave with the old minimum fails with 1100`() {
    val old = minTonLeave();
    scaleFeePrices(2, 1);
    expectOldMinimumRefused(tableWithSeat(), player(1).address, leaveBody(), old, minTonLeave());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Shoot, and a Shoot with the old minimum fails with 1100`() {
    val old = minTonShoot();
    scaleFeePrices(2, 1);
    expectOldMinimumRefused(tableWithTurn(), player(1).address, shootBody(), old, minTonShoot());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Pass, and a Pass with the old minimum fails with 1100`() {
    val old = minTonPass();
    scaleFeePrices(2, 1);
    val body = Pass {}.toCell();
    expectOldMinimumRefused(tableWithTurn(), player(1).address, body, old, minTonPass());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Timeout, and a Timeout with the old minimum fails with 1100`() {
    val old = minTonTimeout();
    scaleFeePrices(2, 1);
    val table = tableWithExpiredTurn();
    val body = timeoutBodyOf(table);
    expectOldMinimumRefused(table, maintainer().address, body, old, minTonTimeout());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of Withdraw, and a Withdraw with the old minimum fails with 1100`() {
    val old = minTonWithdraw();
    scaleFeePrices(2, 1);
    val table = deployTestTable({});
    val body = Withdraw { amount: TEST_BLIND }.toCell();
    val walletBefore = jettonBalanceOf(player(1).address);
    val exact = expectOldMinimumRefused(table, player(1).address, body, old, minTonWithdraw());
    // The new minimum also pays both jetton steps at the doubled prices.
    expect(exact).toHaveSuccessfulTx<InternalTransferStep>({ to: walletOf(player(1).address) });
    expect(jettonBalanceOf(player(1).address)).toEqual(walletBefore + TEST_BLIND);
}

get fun `test table#3 doubling the gas prices raises the minimum TON of InitTable, and an InitTable with the old minimum fails with 1100`() {
    val old = minTonInitTable();
    scaleFeePrices(2, 1);
    val table = deployTableWithNoConfig();
    val body = initTableBody(TableOptions {}.config());
    expectOldMinimumRefused(table, testLobby().address, body, old, minTonInitTable());
}

get fun `test table#3 doubling the gas prices raises the minimum TON of SetNextCards, and a SetNextCards with the old minimum fails with 1100`() {
    val old = minTonSetNextCards();
    scaleFeePrices(2, 1);
    val table = deployTestTable({});
    val body = setNextCardsBody([]);
    expectOldMinimumRefused(table, player(1).address, body, old, minTonSetNextCards());
}

// Review Focus 1: a client reads the minimum, then the fee prices rise by 1.2 before the message
// arrives. The minimum at the old prices times 1.25 still passes.
get fun `test table#3 a message with the minimum at the old prices times 1.25 passes after a price rise of 1.2`() {
    val old = [
        minTonJoin(),
        minTonLeave(),
        minTonShoot(),
        minTonPass(),
        minTonTimeout(),
        minTonWithdraw(),
        minTonInitTable(),
        minTonSetNextCards(),
    ];
    scaleFeePrices(6, 5);
    val raised = [
        minTonJoin(),
        minTonLeave(),
        minTonShoot(),
        minTonPass(),
        minTonTimeout(),
        minTonWithdraw(),
        minTonInitTable(),
        minTonSetNextCards(),
    ];
    var index = 0;
    while (index < old.size()) {
        expect(raised.get(index) > old.get(index)).toBeTrue();
        expect(raised.get(index) <= mulDivCeil(old.get(index), 5, 4)).toBeTrue();
        index += 1;
    }
    val table = deployTestTable({ minPlayers: 3 });
    val join = table.sendJoin(
        player(1).address,
        { value: mulDivCeil(old.get(0), 5, 4), bounce: true },
    );
    expect(join).toHaveSuccessfulTx({ to: table.address });
    expect(table.getSeats().mustGet(1).player == player(1).address).toBeTrue();
}

const V010: Version = {
    major: 0,
    minor: 1,
    patch: 0,
}

get fun `test lobby#1 the open minimum is the factor 1.5 times the lobby step and the deploy message, plus the InitTable minimum with no second factor`() {
    val lobbyStep = calculateGasFee(BASECHAIN, GAS_OPEN_TABLE) +
        calculateForwardFee(
            BASECHAIN,
            DEPLOY_MESSAGE_BITS,
            DEPLOY_MESSAGE_CELLS,
        );
    expect(openMinimum()).toEqual(mulDivCeil(lobbyStep, 3, 2) + minTonInitTable());
    scaleFeePrices(2, 1);
    val doubledStep = calculateGasFee(BASECHAIN, GAS_OPEN_TABLE) +
        calculateForwardFee(
            BASECHAIN,
            DEPLOY_MESSAGE_BITS,
            DEPLOY_MESSAGE_CELLS,
        );
    expect(doubledStep > lobbyStep).toBeTrue();
    expect(openMinimum()).toEqual(mulDivCeil(doubledStep, 3, 2) + minTonInitTable());
}

get fun `test lobby#1 an open with less TON than the open minimum after a doubling of the prices fails with 1800`() {
    val old = openMinimum();
    scaleFeePrices(2, 1);
    expect(openMinimum() > old).toBeTrue();
    val lobby = deployLobby(V010);
    val before = lobby.snapshot();
    val low = openTable(lobby, opener(), validParams(), old);
    expect(low).toHaveSuccessfulTx({ to: lobby.address });
    val refusal = low.findTransaction<TableOpenRefused>({ to: opener().address })!;
    expect(refusal.loadBody<TableOpenRefused>().exitCode).toEqual(1800);
    expect(isDeployed(openedTable(lobby, 0).address)).toBeFalse();
    expect(lobby.snapshot()).toEqual(before);
    val exact = openTable(lobby, opener(), validParams(), openMinimum());
    expect(exact).toHaveSuccessfulTx<ResponseWalletAddress>({ to: openedTable(lobby, 0).address });
    expect(tableOpenedEvents(exact, lobby.address).size()).toEqual(1);
}
