import "@acton/emulation/network"
import "@acton/testing/expect"
import "@acton/types/message"
import "@acton/types/transaction"
import "@contracts/lobby-handlers"
import "@contracts/table-messages"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@tests/helpers/lobby-setup"

get fun `test versioning#3 get_version of a table returns the version that the lobby wrote in its InitTable`() {
    val lobby = deployLobby({ major: 0, minor: 7, patch: 3 });
    val result = openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val table = openedTable(lobby, 0);
    val init = result.findTransaction<InitTable>({ from: lobby.address, to: table.address })!;
    val written = init.loadInMsg<InitTable>().loadBody().config.load().version;
    expect(written).toEqual(Version {
        major: 0,
        minor: 7,
        patch: 3,
    });
    val (major, minor, patch) = table.getVersion();
    expect(major).toEqual(0);
    expect(minor).toEqual(7);
    expect(patch).toEqual(3);
    val (lobbyMajor, lobbyMinor, lobbyPatch) = lobby.getVersion();
    expect(lobbyMajor).toEqual(0);
    expect(lobbyMinor).toEqual(7);
    expect(lobbyPatch).toEqual(3);
}
