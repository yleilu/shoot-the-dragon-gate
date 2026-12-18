// Storage structs of the table. Shared by GameTable and TestGameTable.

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

// Three addresses and a `coins` blind: the cell holds 1023 bits only while the blind is below 2^48.
// A larger blind fails at the serialization, so a deploy with it never starts (principle 6).
@overflow1023_policy("suppress")
struct TableConfig {
    version: Version
    lobby: address     // the lobby that opened the table
    tableIndex: uint64 // the table index that the lobby gave to the table
    jettonMaster: address
    maintainer: address
    blind: coins
    turnTime: uint32   // seconds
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
