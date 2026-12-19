import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@acton/types/message"
import "@contracts/lobby-handlers"
import "@contracts/lobby-messages"
import "@contracts/lobby-storage"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"

const V010: Version = {
    major: 0,
    minor: 1,
    patch: 0,
}

// The bounce of the InitTable deploy that the lobby sent to the table at `tableIndex`.
fun bounceOfDeploy(lobby: GameLobby, tableIndex: int): SendResultList {
    val table = openedTable(lobby, validParams(), tableIndex);
    return deliverBounce(
        lobby,
        table.address,
        InitTable { sendExcessesTo: opener().address }.toCell(),
    );
}

// The one out message of the lobby in the bounce transaction `result`: a TableDeployBounced to
// `to` that carries the rest of the bounced TON. The single step leaves it undelivered.
fun bounceRefundOf(result: SendResultList, lobby: GameLobby, to: address): TableDeployBounced {
    expect(result).toHaveSuccessfulTx({ to: lobby.address });
    val out = result.at(0).outMessages;
    expect(out.size()).toEqual(1);
    val sent = out.at<TableDeployBounced>(0);
    expect(sent.info.dest == to).toBeTrue();
    expect(sent.info.value.grams > grams("0.04")).toBeTrue();
    return sent.loadBody();
}

get fun `test lobby#1 when the deploy message bounces the lobby returns the funds to the opener`() {
    val lobby = deployLobby(V010);
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val balanceBefore = testing.getAccountBalance(lobby.address);
    val result = bounceOfDeploy(lobby, 0);
    expect(bounceRefundOf(result, lobby, opener().address).queryId).toEqual(OPEN_QUERY_ID);
    expect(testing.getAccountBalance(lobby.address) <= balanceBefore).toBeTrue();
    expect(
        lobby.getPendingOpens().exists(openedTable(lobby, validParams(), 0).address),
    ).toBeFalse();
    expect(openOrderOf(lobby).exists(0)).toBeFalse();
}

get fun `test lobby#1 a bounce does not change nextTableIndex and the next open uses a new table index`() {
    val lobby = deployLobby(V010);
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    bounceOfDeploy(lobby, 0);
    expect(lobby.getNextTableIndex()).toEqual(2);
    val result = openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val table2 = openedTable(lobby, validParams(), 2);
    expect(result).toHaveSuccessfulTx({ from: lobby.address, to: table2.address });
    expect(table2.getConfig().origin.load().tableIndex).toEqual(2);
    expect(lobby.getNextTableIndex()).toEqual(3);
    expect(table2.address == openedTable(lobby, validParams(), 0).address).toBeFalse();
    expect(table2.address == openedTable(lobby, validParams(), 1).address).toBeFalse();
}

get fun `test lobby#1 a bounce after a later open refunds the opener of the bounced table`() {
    val lobby = deployLobby(V010);
    val openerA = testing.treasury("opener A");
    val openerB = testing.treasury("opener B");
    openTable(lobby, openerA, validParams(), MIN_TON_OPEN_TABLE);
    openTable(lobby, openerB, validParams(), MIN_TON_OPEN_TABLE);
    val result = bounceOfDeploy(lobby, 0);
    bounceRefundOf(result, lobby, openerA.address);
    val opens = lobby.getPendingOpens();
    expect(opens.exists(openedTable(lobby, validParams(), 1).address)).toBeTrue();
    expect(
        opens.get(openedTable(lobby, validParams(), 1).address).loadValue().opener ==
            openerB.address,
    ).toBeTrue();
    expect(openOrderOf(lobby).exists(1)).toBeTrue();
}

get fun `test lobby#1 a bounce from an address with no pending open changes nothing`() {
    val lobby = deployLobby(V010);
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val before = lobby.snapshot();
    val orderBefore = openOrderOf(lobby);
    val result = deliverBounce(
        lobby,
        testing.treasury("stranger").address,
        InitTable { sendExcessesTo: opener().address }.toCell(),
    );
    expect(result).toHaveSuccessfulTx({ to: lobby.address });
    expect(result.at(0).outMessages.size()).toEqual(0);
    expect(lobby.snapshot()).toEqual(before);
    expect(openOrderOf(lobby)).toEqual(orderBefore);
}

get fun `test lobby#1 a second bounce of the same table changes nothing after the first refund`() {
    val lobby = deployLobby(V010);
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    bounceOfDeploy(lobby, 0);
    val before = lobby.snapshot();
    val result = bounceOfDeploy(lobby, 0);
    expect(result.at(0).outMessages.size()).toEqual(0);
    expect(lobby.snapshot()).toEqual(before);
}
