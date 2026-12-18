// One function for each event.
import "rules"
import "table-messages"
import "table-storage"

// The values of the upkeep event and of the upkeep getter.
fun GameState.upkeepState(self): UpkeepState {
    if (self.turn == null) {
        return {
            roundId: self.roundId,
            playerOnTurn: null,
            turnDeadline: 0,
        };
    }
    return {
        roundId: self.roundId,
        playerOnTurn: self.seats.mustGet(self.turn.seatKey).player,
        turnDeadline: self.turn.deadline,
    };
}

fun emitSeatAdded(player: address, seatKey: uint32) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: SeatAdded {
            player: player,
            seatKey: seatKey,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitSeatRemoved(player: address, reason: SeatRemovedReason) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: SeatRemoved {
            player: player,
            reason: reason,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitTurnSkipped(player: address) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: TurnSkipped { player: player },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitUpkeepState(upkeep: UpkeepState) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: upkeep,
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitRoundStarted(roundId: int, player: address, gate1: int, gate2: int) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: RoundStarted {
            roundId: roundId,
            player: player,
            gate1: gate1,
            gate2: gate2,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitBalanceChanged(player: address, balance: coins, reason: BalanceChangedReason) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: BalanceChanged {
            player: player,
            balance: balance,
            reason: reason,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitPotChanged(pot: coins) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: PotChanged { pot: pot },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitPotEnded(pot: coins) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: PotEnded { pot: pot },
    });
    event.send(SEND_MODE_REGULAR);
}

// A round that ends with no Shoot leaves the defaults: no third card, no choice, no bet and no amount.
fun emitRoundEnded(
    roundId: int,
    player: address,
    outcome: Outcome,
    thirdCard: uint8? = null,
    choice: Choice? = null,
    bet: coins = 0,
    amount: coins = 0,
) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: RoundEnded {
            roundId: roundId,
            player: player,
            outcome: outcome,
            thirdCard: thirdCard,
            choice: choice,
            bet: bet,
            amount: amount,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitTableWalletSet(wallet: address) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: TableWalletSet { wallet: wallet },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitDepositAccepted(player: address, amount: coins) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: DepositAccepted {
            player: player,
            amount: amount,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitStrayJettons(amount: coins) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: StrayJettons { amount: amount },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitWithdrawSent(player: address, amount: coins, queryId: uint64) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: WithdrawSent {
            player: player,
            amount: amount,
            queryId: queryId,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

fun emitWithdrawReturned(player: address, amount: coins, queryId: uint64) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: WithdrawReturned {
            player: player,
            amount: amount,
            queryId: queryId,
        },
    });
    event.send(SEND_MODE_REGULAR);
}
