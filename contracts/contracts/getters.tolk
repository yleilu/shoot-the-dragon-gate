// One function for each getter. Each function loads only the reference of the root cell
// that it reads.
import "events"
import "ledger"
import "table-messages"
import "table-storage"

struct LedgerView {
    pot: coins
    acceptedTotal: coins
    withdrawnTotal: coins
}

struct TurnView {
    seatKey: uint32
    player: address
    gate1: uint8
    gate2: uint8
    deadline: uint32
}

struct RoundView {
    roundId: uint64
    turn: TurnView?
    cursor: uint32
}

struct ShoeView {
    cardsLeft: uint16
    fullSize: uint16
}

// The config, or null before the table accepts InitTable.
fun configOf(root: cell): TableConfig? {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    val config = storage.config;
    return config == null ? null : config.load();
}

fun ledgerOf(root: cell): Ledger {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    return storage.ledger.load();
}

fun gameOf(root: cell): GameState {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    return storage.game.load();
}

fun getUpkeepState(root: cell): UpkeepState {
    return gameOf(root).upkeepState();
}

// 0, 0 and 0 before the table accepts InitTable (contracts/table.md, Getters).
fun getVersion(root: cell): (int, int, int) {
    val config = configOf(root);
    if (config == null) {
        return (0, 0, 0);
    }
    return (config.version.major, config.version.minor, config.version.patch);
}

fun getOrigin(root: cell): TableOrigin {
    val storage = lazy TableStorage.fromCell(root, { assertEndAfterReading: false });
    return storage.origin;
}

fun getConfig(root: cell): TableConfig? {
    return configOf(root);
}

fun getTableWallet(root: cell): address? {
    return ledgerOf(root).tableWallet;
}

fun getLedger(root: cell): LedgerView {
    val ledger = ledgerOf(root);
    return {
        pot: ledger.pot,
        acceptedTotal: ledger.acceptedTotal,
        withdrawnTotal: ledger.withdrawnTotal,
    };
}

fun getBalances(root: cell): map<address, coins> {
    return ledgerOf(root).balances;
}

fun getBalance(root: cell, player: address): coins {
    return ledgerOf(root).balanceOf(player);
}

fun getSeats(root: cell): map<uint32, Seat> {
    return gameOf(root).seats;
}

fun getRound(root: cell): RoundView {
    val game = gameOf(root);
    if (game.turn == null) {
        return {
            roundId: game.roundId,
            turn: null,
            cursor: game.cursor,
        };
    }
    val turn = game.turn;
    return {
        roundId: game.roundId,
        turn: {
            seatKey: turn.seatKey,
            player: game.seats.mustGet(turn.seatKey).player,
            gate1: turn.gate1,
            gate2: turn.gate2,
            deadline: turn.deadline,
        },
        cursor: game.cursor,
    };
}

// A full shoe size of 0 before the table accepts InitTable (contracts/table.md, Getters).
fun getShoe(root: cell): ShoeView {
    val cardsLeft = gameOf(root).shoe.cardsLeft;
    val config = configOf(root);
    return { cardsLeft: cardsLeft, fullSize: config == null ? 0 : config.deckCount * 52 };
}

fun getWithdrawsInFlight(root: cell): map<uint64, InFlightWithdraw> {
    return ledgerOf(root).withdrawsInFlight;
}
