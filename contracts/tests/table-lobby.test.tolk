import "@acton/testing/expect"
import "@contracts/getters"
import "@contracts/lobby-handlers"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@wrappers/JettonMinter.gen"
import "@tests/helpers/lobby-setup"
import "@tests/helpers/table-setup"

get fun `test table#1 a table that the lobby deploys has round id 0, a pot of 0, no seat, no turn, a full shoe and its table wallet`() {
    val lobby = deployLobby({ major: 0, minor: 1, patch: 0 });
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val table = openedTable(lobby, validParams(), 0);
    val round = table.getRound();
    expect(round.roundId).toEqual(0);
    expect(round.turn == null).toBeTrue();
    expect(table.getLedger().pot).toEqual(0);
    expect(table.getSeats()).toBeEmpty();
    val shoe = table.getShoe();
    expect(shoe.cardsLeft).toEqual(shoe.fullSize);
    expect(shoe.fullSize).toEqual(52);
    expect(table.getTableWallet()! == jettonMinter().getWalletAddress(table.address)).toBeTrue();
}
