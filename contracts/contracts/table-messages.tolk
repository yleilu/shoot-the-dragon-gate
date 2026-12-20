// The message structs, the event structs and the union of the accepted messages.
// Each opcode and each event id is the CRC-32 of the struct name.
import "@jetton/contracts/messages"
import "rules"
import "table-storage"

// The fields of the InMessage that the handlers read. Tolk maps the InMessage fields to TVM
// instructions, so a contract file cannot pass `in` to a shared function. It passes this struct.
struct TableInMessage {
    senderAddress: address
    valueCoins: coins
    body: slice
}

// The fields of the InMessageBounced that the bounce handler reads, for the same reason.
struct TableBouncedMessage {
    senderAddress: address
    bouncedBody: slice
}

// The config of the table, from the lobby of the origin (contracts/table.md, Init).
struct (0x2e0e02c5) InitTable {
    config: Cell<TableConfig>
    // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
    sendExcessesTo: address
    // WIP end: docs/specs/contracts/table.md Init
}

struct (0x885377e9) Join {}

struct (0x5a71afd4) Leave {}

struct (0xb185d3ba) Shoot {
    bet: coins
    choice: Choice?
}

struct (0x6e427b1a) Pass {}

struct (0x4efc4c0e) Timeout {
    roundId: uint64
}

struct (0x4ca83dc8) Withdraw {
    amount: coins
}

type TableMessage =
    | InitTable
    | Join
    | Leave
    | Shoot
    | Pass
    | Timeout
    | Withdraw
    | TransferNotificationForRecipient
    | ResponseWalletAddress

// The upkeep event body, and the return type of the upkeep getter. Frozen across versions.
struct (0xa4c690d5) UpkeepState {
    roundId: uint64
    playerOnTurn: address? // null when no turn waits
    turnDeadline: uint32   // 0 when no turn waits
}

// Sent when a Join succeeds.
struct (0x44f387b6) SeatAdded {
    player: address
    seatKey: uint32
}

enum SeatRemovedReason {
    Leave = 0
    ShortTurn = 1
    Timeout = 2
}

// Sent when a seat is removed.
struct (0x32aad3ef) SeatRemoved {
    player: address
    reason: SeatRemovedReason
}

// Sent when a turn start skips a player with a balance of less than one blind.
struct (0x2103e3ac) TurnSkipped {
    player: address
}

// Sent when the table draws the gate cards.
struct (0x5e9eaa91) RoundStarted {
    roundId: uint64
    player: address
    gate1: uint8
    gate2: uint8
}

enum BalanceChangedReason {
    Deposit = 0
    Blind = 1
    Result = 2
    Withdraw = 3
    WithdrawReturned = 4
}

// Sent when a player balance changes.
struct (0xdde2dd54) BalanceChanged {
    player: address
    balance: coins
    reason: BalanceChangedReason
}

// Sent when the pot changes.
struct (0x007ce439) PotChanged {
    pot: coins
}

// Sent when the pot check ends the pot. `pot` is the amount that stays for the new pot.
struct (0x8b285122) PotEnded {
    pot: coins
}

// Sent when a round ends. `hitCard` and `choice` are null when no Shoot ended the round.
// `amount` is the jetton amount that the result moved.
struct (0x278c9b20) RoundEnded {
    roundId: uint64
    player: address
    outcome: Outcome
    hitCard: uint8?
    choice: Choice?
    bet: coins
    amount: coins
}

// Sent when the table stores its table wallet.
struct (0x38d51734) TableWalletSet {
    wallet: address
}

// Sent when the table credits a deposit.
struct (0x722cb1a0) DepositAccepted {
    player: address
    amount: coins
}

// Sent when a Withdraw sends its jetton transfer. `queryId` is the key of its withdraw in flight.
struct (0x9c080ee7) WithdrawSent {
    player: address
    amount: coins
    queryId: uint64
}

// Sent when a notification from the table wallet has no transfer initiator.
struct (0x55c40ab3) StrayJettons {
    amount: coins
}

// Sent when a bounced AskToTransfer returns a Withdraw to the balance of the player. `queryId` is
// the key of its withdraw in flight.
struct (0xd3bf62bd) WithdrawReturned {
    player: address
    amount: coins
    queryId: uint64
}
