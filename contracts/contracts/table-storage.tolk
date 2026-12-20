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
    // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
    initPayer: address?           // the payer of the last accepted InitTable, null before the first
    // WIP end: docs/specs/contracts/table.md Init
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

// The lobby and the table index of a table. The deploy data holds it, and it never changes.
struct TableOrigin {
    lobby: address     // the lobby that opened the table
    tableIndex: uint64 // the table index that the lobby gave to the table
}

struct TableConfig {
    version: Version
    jettonMaster: address
    maintainer: address
    blind: coins
    turnTime: uint32 // seconds
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

// The root cell: the origin and up to three references. So a reader loads only the part that it
// needs.
struct TableStorage {
    origin: TableOrigin        // set at the deploy. It never changes.
    config: Cell<TableConfig>? // null until the table accepts InitTable
    ledger: Cell<Ledger>
    game: Cell<GameState>
}

// The loaded parts of the root cell.
struct TableState {
    origin: TableOrigin
    config: TableConfig? // null until the table accepts InitTable
    ledger: Ledger
    game: GameState
}

// Reads the origin and the first references of the root cell only. A root cell with more
// references (TestGameTable) also loads. The config loads only when the root holds one.
fun TableState.fromRoot(root: cell): TableState {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    val config = storage.config;
    return {
        origin: storage.origin,
        config: config == null ? null : config.load(),
        ledger: storage.ledger.load(),
        game: storage.game.load(),
    };
}

fun TableStorage.fromState(state: TableState): TableStorage {
    val config = state.config;
    return {
        origin: state.origin,
        config: config == null ? null : config.toCell(),
        ledger: state.ledger.toCell(),
        game: state.game.toCell(),
    };
}

// The initial state of contracts/table.md, Storage layout: the origin, no config, an empty ledger
// and the deploy game state with an empty shoe. It does not depend on the config.
fun TableState.initial(origin: TableOrigin): TableState {
    return {
        origin: origin,
        config: null,
        ledger: {
            tableWallet: null,
            // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
            initPayer: null,
            // WIP end: docs/specs/contracts/table.md Init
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
            shoe: { cardsLeft: 0, counts: 0 },
        },
    };
}
