// One function for each message, and the dispatch.
import "@stdlib/reflection"
import "@jetton/contracts/messages"
import "events"
import "fees"
import "ledger"
import "rules"
import "seats"
import "shoe"
import "table-config"
import "table-errors"
import "table-messages"
import "table-storage"

// Checks in the order of table.md, Message checks. Stores the config and fills the shoe, then
// asks the jetton master for the table wallet with the rest of the TON (contracts/jetton.md,
// Wallet discovery, step 2).
fun handleInitTable(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (in.senderAddress == state.origin.lobby) throw TableError.NotLobby as int;
    assert (state.config == null) throw TableError.AlreadyInitialized as int;
    val msg = InitTable.fromSlice(in.body);
    val config = msg.config.load();
    val error = config.firstError();
    assert (error == null) throw error!;
    requireTon(in, MIN_TON_INIT_TABLE);
    state.config = config;
    state.game.shoe = Shoe.full(config.deckCount);
    // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
    state.ledger.initPayer = msg.sendExcessesTo;
    // WIP end: docs/specs/contracts/table.md Init
    requestTableWallet(config.jettonMaster, in.valueCoins);
}

// Checks in the order of table.md, Message checks. Stores the table wallet of the reply
// (contracts/jetton.md, Wallet discovery, step 4).
fun handleResponseWalletAddress(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (in.senderAddress == state.config!.jettonMaster) throw TableError.NotJettonMaster as int;
    assert (state.ledger.tableWallet == null) throw TableError.WalletKnown as int;
    val msg = ResponseWalletAddress.fromSlice(in.body);
    if (msg.jettonWalletAddress != null) {
        state.ledger.tableWallet = msg.jettonWalletAddress;
        emitTableWalletSet(msg.jettonWalletAddress);
    }
    // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
    val payer = state.ledger.initPayer;
    if (payer != null) {
        returnExcess(payer, in.valueCoins);
    }
    // WIP end: docs/specs/contracts/table.md Init
}

// Checks in the order of table.md, Message checks. A null table wallet also fails the check.
// After the check, nothing throws: the notification has no bounce (contracts/jetton.md,
// Deposit). The table reads no field of the forward payload.
fun handleTransferNotification(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    val tableWallet = state.ledger.tableWallet;
    assert (
        tableWallet != null && in.senderAddress == tableWallet
    ) throw TableError.NotTableWallet as int;
    val msg = TransferNotificationForRecipient.fromSlice(in.body);
    if (msg.transferInitiator == null) {
        emitStrayJettons(msg.jettonAmount); // a mint: the jettons are stray
        return;
    }
    val player = msg.transferInitiator;
    state.ledger.credit(player, msg.jettonAmount);
    emitDepositAccepted(player, msg.jettonAmount);
    emitBalanceChanged(player, state.ledger.balanceOf(player), BalanceChangedReason.Deposit);
    returnExcess(player, in.valueCoins);
}

// Checks in the order of table.md, Message checks. Then the steps of contracts/jetton.md,
// Withdraw transfer. The TON goes on with the jetton transfer, so no excess returns here.
fun handleWithdraw(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    val player = in.senderAddress;
    assert (state.game.seatKeyOf(player) == null) throw TableError.SeatedWithdraw as int;
    val msg = Withdraw.fromSlice(in.body);
    assert (msg.amount <= state.ledger.balanceOf(player)) throw TableError.AboveBalance as int;
    val tableWallet = state.ledger.tableWallet;
    assert (tableWallet != null) throw TableError.WalletUnknown as int;
    assert (player.getWorkchain() == BASECHAIN) throw TableError.WrongWorkchain as int;
    requireTon(in, MIN_TON_WITHDRAW);

    val now = blockchain.now();
    state.ledger.dropStaleWithdraws(now);
    val queryId = state.ledger.startWithdraw(player, msg.amount, now);
    emitWithdrawSent(player, msg.amount, queryId);
    emitBalanceChanged(player, state.ledger.balanceOf(player), BalanceChangedReason.Withdraw);
    sendWithdrawTransfer(tableWallet, queryId, player, msg.amount, in.valueCoins);
}

// Checks in the order of table.md, Message checks. A Join seats only the sender.
fun handleJoin(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (state.game.seatKeyOf(in.senderAddress) == null) throw TableError.AlreadySeated as int;
    assert (state.game.seatCount() < state.config!.maxSeats) throw TableError.TableFull as int;
    assert (
        state.ledger.balanceOf(in.senderAddress) >= state.config!.blind
    ) throw TableError.JoinBelowBlind as int;
    requireTon(in, MIN_TON_JOIN);
    val seatKey = state.game.addSeat(in.senderAddress);
    emitSeatAdded(in.senderAddress, seatKey);
    if (state.game.turn == null && state.game.seatCount() == state.config!.minPlayers) {
        advanceTurn(mutate state, mutate sourceState, pick);
    }
    returnExcess(in.senderAddress, in.valueCoins);
}

// Checks in the order of table.md, Message checks. A Leave moves no money. A Leave from the
// player on turn is a Pass, then a Leave, as one step. The pot check runs after it.
fun handleLeave(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    val seatKey = state.game.seatKeyOf(in.senderAddress);
    assert (seatKey != null) throw TableError.NotSeated as int;
    requireTon(in, MIN_TON_LEAVE);
    val onTurn = state.game.turn != null && state.game.turn.seatKey == seatKey!;
    if (onTurn) {
        state.game.turn = null;
        emitRoundEnded(state.game.roundId, in.senderAddress, Outcome.Leave);
    }
    state.game.removeSeat(seatKey!);
    emitSeatRemoved(in.senderAddress, SeatRemovedReason.Leave);
    if (onTurn) {
        state.game.runPotCheck(state.ledger.pot, state.config!.blind);
        emitUpkeepState(state.game.upkeepState());
        advanceTurn(mutate state, mutate sourceState, pick);
    }
    returnExcess(in.senderAddress, in.valueCoins);
}

// Checks in the order of table.md, Message checks. Then the effects of a Shoot.
fun handleShoot(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (state.game.turn != null) throw TableError.NoTurn as int;
    val turn = state.game.turn;
    var seat = state.game.seats.mustGet(turn.seatKey);
    assert (seat.player == in.senderAddress) throw TableError.NotOnTurn as int;
    assert (blockchain.now() < turn.deadline) throw TableError.TurnExpired as int;
    val msg = Shoot.fromSlice(in.body);
    assert (msg.bet >= state.config!.blind) throw TableError.BetBelowBlind as int;
    assert (msg.bet <= state.ledger.pot) throw TableError.BetAbovePot as int;
    val balance = state.ledger.balanceOf(seat.player);
    val worstLoss = worstLossFactor(turn.gate1, turn.gate2) * msg.bet;
    assert (balance >= worstLoss) throw TableError.BalanceTooLow as int;
    val equalRanks = rankOf(turn.gate1) == rankOf(turn.gate2);
    assert (!equalRanks || msg.choice != null) throw TableError.ChoiceMissing as int;
    requireTon(in, MIN_TON_SHOOT);

    val hitCard = state.game.shoe.draw(mutate sourceState, pick);
    val result = shootResult(turn.gate1, turn.gate2, hitCard, msg.choice, msg.bet);
    // payFromPot gets only an amount above 0, so it never stores a balance of 0.
    if (result.toPot >= 0) {
        state.ledger.payToPot(seat.player, result.toPot);
    } else {
        state.ledger.payFromPot(seat.player, -result.toPot);
    }
    emitBalanceChanged(
        seat.player,
        state.ledger.balanceOf(seat.player),
        BalanceChangedReason.Result,
    );
    emitPotChanged(state.ledger.pot);
    seat.timeoutCount = 0;
    state.game.seats.set(turn.seatKey, seat);
    state.game.turn = null;
    emitRoundEnded(
        state.game.roundId,
        seat.player,
        result.outcome,
        hitCard,
        equalRanks ? msg.choice : null, // the table ignores the choice when the ranks differ
        msg.bet,
        abs(result.toPot),
    );
    state.game.runPotCheck(state.ledger.pot, state.config!.blind);
    emitUpkeepState(state.game.upkeepState());
    advanceTurn(mutate state, mutate sourceState, pick);
    returnExcess(in.senderAddress, in.valueCoins);
}

// Checks in the order of table.md, Message checks. A Pass moves no money.
fun handlePass(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (state.game.turn != null) throw TableError.NoTurn as int;
    val turn = state.game.turn;
    var seat = state.game.seats.mustGet(turn.seatKey);
    assert (seat.player == in.senderAddress) throw TableError.NotOnTurn as int;
    assert (blockchain.now() < turn.deadline) throw TableError.TurnExpired as int;
    requireTon(in, MIN_TON_PASS);

    seat.timeoutCount = 0;
    state.game.seats.set(turn.seatKey, seat);
    state.game.turn = null;
    emitRoundEnded(state.game.roundId, seat.player, Outcome.Pass);
    state.game.runPotCheck(state.ledger.pot, state.config!.blind);
    emitUpkeepState(state.game.upkeepState());
    advanceTurn(mutate state, mutate sourceState, pick);
    returnExcess(in.senderAddress, in.valueCoins);
}

// Checks in the order of table.md, Message checks. A Timeout moves no money. It acts on the
// player on turn, and its excess goes to the maintainer.
fun handleTimeout(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
) {
    assert (in.senderAddress == state.config!.maintainer) throw TableError.NotMaintainer as int;
    val msg = Timeout.fromSlice(in.body);
    val turn = state.game.turn;
    assert (turn != null && msg.roundId == state.game.roundId) throw TableError.WrongRoundId as int;
    assert (blockchain.now() >= turn.deadline) throw TableError.TurnNotExpired as int;
    requireTon(in, MIN_TON_TIMEOUT);

    var seat = state.game.seats.mustGet(turn.seatKey);
    seat.timeoutCount += 1;
    state.game.turn = null;
    emitRoundEnded(state.game.roundId, seat.player, Outcome.Timeout);
    // The second Timeout in a row removes the seat, so the stored count is never above 1.
    if (seat.timeoutCount >= 2) {
        state.game.removeSeat(turn.seatKey);
        emitSeatRemoved(seat.player, SeatRemovedReason.Timeout);
    } else {
        state.game.seats.set(turn.seatKey, seat);
    }
    state.game.runPotCheck(state.ledger.pot, state.config!.blind);
    emitUpkeepState(state.game.upkeepState());
    advanceTurn(mutate state, mutate sourceState, pick);
    returnExcess(in.senderAddress, in.valueCoins);
}

// Runs the address check, then the steps of contracts/jetton.md, Failed withdraw. A bounce that is
// not of a withdraw in flight changes nothing. Before init the table wallet is null, so the table
// ignores each bounce (contracts/table.md, Init). After the address check nothing throws: a throw
// loses the bounce and the amount of the player (principle 2).
fun handleTableBounce(in: TableBouncedMessage, mutate state: TableState, initialRoot: InitialRoot) {
    checkInitialAddress(state.origin, initialRoot);
    val tableWallet = state.ledger.tableWallet;
    if (tableWallet == null || in.senderAddress != tableWallet) {
        return;
    }
    // Only256BitsOfBody: the prefix 0xFFFFFFFF, then the first 256 bits of the AskToTransfer.
    var body = in.bouncedBody;
    val (opcode, opcodeBits) = reflect.serializationPrefixOf<AskToTransfer>();
    if (body.remainingBitsCount() < 32 + opcodeBits + 64) {
        return;
    }
    body.skipBouncedPrefix();
    if (body.loadUint(opcodeBits) != opcode) {
        return;
    }
    val queryId = body.loadUint(64);
    val record = state.ledger.returnWithdraw(queryId);
    if (record == null) {
        return;
    }
    emitWithdrawReturned(record.player, record.amount, queryId);
    emitBalanceChanged(
        record.player,
        state.ledger.balanceOf(record.player),
        BalanceChangedReason.WithdrawReturned,
    );
}

// Whether `body` starts with the opcode of InitTable.
fun isInitTable(body: slice): bool {
    val (opcode, opcodeBits) = reflect.serializationPrefixOf<InitTable>();
    return body.remainingBitsCount() >= opcodeBits && body.preloadUint(opcodeBits) == opcode;
}

// Before init, the table accepts only InitTable and an empty body (contracts/table.md, Init).
fun requireInitialized(state: TableState) {
    assert (state.config != null) throw TableError.NotInitialized as int;
}

// Runs the address check, then calls the handler of the message. Before init, each message other
// than InitTable fails with NotInitialized. An unknown opcode throws 0xFFFF.
fun dispatchTableMessage(
    in: TableInMessage,
    mutate state: TableState,
    mutate sourceState: cell?,
    pick: DrawPick,
    initialRoot: InitialRoot,
) {
    // Also the first message of a deploy.
    checkInitialAddress(state.origin, initialRoot);
    if (in.body.isEmpty()) {
        return; // a TON top-up for the storage fee
    }
    if (!isInitTable(in.body)) {
        requireInitialized(state);
    }
    val msg = lazy TableMessage.fromSlice(in.body);
    match (msg) {
        InitTable => handleInitTable(in, mutate state, mutate sourceState, pick),
        Join => handleJoin(in, mutate state, mutate sourceState, pick),
        Leave => handleLeave(in, mutate state, mutate sourceState, pick),
        Shoot => handleShoot(in, mutate state, mutate sourceState, pick),
        Pass => handlePass(in, mutate state, mutate sourceState, pick),
        Timeout => handleTimeout(in, mutate state, mutate sourceState, pick),
        Withdraw => handleWithdraw(in, mutate state, mutate sourceState, pick),
        TransferNotificationForRecipient => handleTransferNotification(
            in,
            mutate state,
            mutate sourceState,
            pick,
        ),
        ResponseWalletAddress => handleResponseWalletAddress(
            in,
            mutate state,
            mutate sourceState,
            pick,
        ),
        else => throw 0xFFFF,
    }
}
