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
