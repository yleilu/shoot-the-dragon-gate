// The error codes of the table (contracts/table.md, Error codes).
enum TableError {
    // Start
    DeckCount = 1000
    MinPlayers = 1001
    MaxSeats = 1002
    MinAboveMax = 1003
    NotInitialState = 1004
    BlindZero = 1005
    TurnTimeTooLong = 1006
    // Init
    NotInitialized = 1007
    NotLobby = 1008
    AlreadyInitialized = 1009
    // Fees
    NotEnoughTon = 1100
    // Seats
    AlreadySeated = 1200
    NotSeated = 1201
    TableFull = 1202
    JoinBelowBlind = 1203
    // Turn
    NoTurn = 1300
    NotOnTurn = 1301
    TurnExpired = 1302
    TurnNotExpired = 1303
    WrongRoundId = 1304
    NotMaintainer = 1305
    // Bet
    BetBelowBlind = 1400
    BetAbovePot = 1401
    BalanceTooLow = 1402
    ChoiceMissing = 1403
    // Money
    SeatedWithdraw = 1500
    AboveBalance = 1501
    WalletUnknown = 1502
    WrongWorkchain = 1503
    // Jetton
    NotTableWallet = 1600
    NotJettonMaster = 1601
    WalletKnown = 1602
}
