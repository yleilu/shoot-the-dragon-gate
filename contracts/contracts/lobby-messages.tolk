// The messages of GameLobby (contracts/lobby.md, Open a table). Each opcode is the CRC-32 of the
// struct name.

// The fields that the opener chooses. The lobby sets the other fields of the table config.
struct TableParams {
    blind: coins
    turnTime: uint32 // seconds
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

struct (0x51c813df) OpenTable {
    queryId: uint64
    params: TableParams
}

// Sent to the opener when a check of the open fails. It carries the remaining TON.
struct (0x807324c9) TableOpenRefused {
    queryId: uint64
    exitCode: uint16
}

// Sent to the opener when the deploy of its table bounces. It carries the bounced TON.
struct (0xad4ae6b5) TableDeployBounced {
    queryId: uint64
}

// The fields of the InMessage that the handlers read, because a contract file cannot pass `in`
// to a shared function.
struct LobbyInMessage {
    senderAddress: address
    valueCoins: coins
    body: slice
}

// The fields of the InMessageBounced that the bounce handler reads, for the same reason.
struct LobbyBouncedMessage {
    senderAddress: address
    valueCoins: coins
}
