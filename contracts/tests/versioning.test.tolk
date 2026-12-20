import "@acton/testing/expect"
import "@contracts/lobby-handlers"
import "@wrappers/GameLobby.gen"
import "@wrappers/GameTable.gen"
import "@tests/helpers/lobby-setup"

get fun `test versioning#3 a table that the lobby deploys returns the version of the lobby`() {
    val lobby = deployLobby({ major: 0, minor: 7, patch: 3 });
    openTable(lobby, opener(), validParams(), MIN_TON_OPEN_TABLE);
    val (major, minor, patch) = openedTable(lobby, validParams(), 0).getVersion();
    expect(major).toEqual(0);
    expect(minor).toEqual(7);
    expect(patch).toEqual(3);
    val (lobbyMajor, lobbyMinor, lobbyPatch) = lobby.getVersion();
    expect(lobbyMajor).toEqual(0);
    expect(lobbyMinor).toEqual(7);
    expect(lobbyPatch).toEqual(3);
}
