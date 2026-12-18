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
