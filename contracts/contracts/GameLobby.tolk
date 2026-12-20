// The lobby. It opens GameTable contracts. Each entry point and each getter calls a shared module.
import "lobby-handlers"
import "lobby-messages"
import "lobby-storage"

contract GameLobby {
    storage: LobbyStorage
    incomingMessages: OpenTable
}

fun onInternalMessage(in: InMessage) {
    var storage = LobbyStorage.fromCell(contract.getData());
    val lobbyIn: LobbyInMessage = {
        senderAddress: in.senderAddress,
        valueCoins: in.valueCoins,
        body: in.body,
    };
    dispatchLobbyMessage(lobbyIn, mutate storage);
    contract.setData(storage.toCell());
}

fun onBouncedMessage(in: InMessageBounced) {
    var storage = LobbyStorage.fromCell(contract.getData());
    val bounce: LobbyBouncedMessage = {
        senderAddress: in.senderAddress,
        valueCoins: in.valueCoins,
    };
    handleLobbyBounce(bounce, mutate storage);
    contract.setData(storage.toCell());
}

get fun get_version(): (int, int, int) {
    val version = LobbyStorage.fromCell(contract.getData()).version;
    return (version.major, version.minor, version.patch);
}

get fun get_next_table_index(): int {
    return LobbyStorage.fromCell(contract.getData()).nextTableIndex;
}

get fun get_table_address(params: TableParams, tableIndex: int): address {
    val storage = LobbyStorage.fromCell(contract.getData());
    return lobbyTableAddress(storage.tableConfig(params, tableIndex));
}

get fun get_pending_opens(): map<address, PendingOpen> {
    return LobbyStorage.fromCell(contract.getData()).pendingOpens;
}
