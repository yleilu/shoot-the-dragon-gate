// Storage structs of the table. Shared by GameTable and TestGameTable.

struct Shoe {
    cardsLeft: uint16
    counts: uint208 // 52 counts of 4 bits. Count i is the number of cards of value i in the shoe.
}
