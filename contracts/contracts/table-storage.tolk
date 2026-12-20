// Storage structs of the table. Shared by GameTable and TestGameTable.
import "shoe"

struct Shoe {
    cardsLeft: uint16
    counts: uint208 // 52 counts of 4 bits. Count i is the number of cards of value i in the shoe.
}

struct InFlightWithdraw {
    player: address
    amount: coins
    sentAt: uint32
}

struct Ledger {
    tableWallet: address?         // null until the jetton master replies
    initPayer: address?           // the payer of the last accepted InitTable, null before the first
    balances: map<address, coins> // holds only balances above 0
    pot: coins
    acceptedTotal: coins          // sum of all accepted deposits
    withdrawnTotal: coins         // sum of all withdraws, in flight included
    nextQueryId: uint64
    withdrawsInFlight: map<uint64, InFlightWithdraw>
}

struct Seat {
    player: address
    paid: bool          // paid the pot blind of the current pot
    pendingSkip: bool
    timeoutCount: uint2 // 0 or 1. At 2, the seat is removed.
}

struct Turn {
    seatKey: uint32
    gate1: uint8     // card value 0 to 51
    gate2: uint8
    deadline: uint32 // block time
}

struct GameState {
    seats: map<uint32, Seat> // key: seat key
    nextSeatKey: uint32      // starts at 1
    cursor: uint32           // starts at 0
    roundId: uint64          // starts at 0
    turn: Turn?              // null when no turn waits
    shoe: Shoe
}

struct Version {
    major: uint16
    minor: uint16
    patch: uint16
}

// The fields that the lobby sets. They sit in their own cell, so TableConfig fits in 1023 bits.
struct TableOrigin {
    lobby: address     // the lobby that opened the table
    tableIndex: uint64 // the table index that the lobby gave to the table
}

struct TableConfig {
    version: Version
    origin: Cell<TableOrigin>
    jettonMaster: address
    maintainer: address
    blind: coins
    turnTime: uint32 // seconds
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

// The root cell. Each part is a reference, so a reader loads only the part that it needs.
struct TableStorage {
    config: Cell<TableConfig>
    ledger: Cell<Ledger>
    game: Cell<GameState>
}

// The loaded parts of the root cell.
struct TableState {
    config: TableConfig
    ledger: Ledger
    game: GameState
}

// Reads the first three references of the root cell only. A root cell with more references
// (TestGameTable) also loads.
fun TableState.fromRoot(root: cell): TableState {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    return {
        config: storage.config.load(),
        ledger: storage.ledger.load(),
        game: storage.game.load(),
    };
}

fun TableStorage.fromState(state: TableState): TableStorage {
    return {
        config: state.config.toCell(),
        ledger: state.ledger.toCell(),
        game: state.game.toCell(),
    };
}

// The initial state of contracts/table.md, Storage layout: an empty ledger and a new game state.
// Valid for a deck count of 1 to 15 (Shoe.full). The start check runs item 1 before item 7 builds
// this state.
fun TableState.initial(config: TableConfig): TableState {
    return {
        config: config,
        ledger: {
            tableWallet: null,
            initPayer: null,
            balances: createEmptyMap<address, coins>(),
            pot: 0,
            acceptedTotal: 0,
            withdrawnTotal: 0,
            nextQueryId: 0,
            withdrawsInFlight: createEmptyMap<uint64, InFlightWithdraw>(),
        },
        game: {
            seats: createEmptyMap<uint32, Seat>(),
            nextSeatKey: 1,
            cursor: 0,
            roundId: 0,
            turn: null,
            shoe: Shoe.full(config.deckCount),
        },
    };
}
