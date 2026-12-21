// The handlers of OpenTable and TableReady (contracts/lobby.md, Open a table, Table address and
// Table ready).
import "@stdlib/reflection"
import "@gen/GameTable.code"
import "@jetton/contracts/messages"
import "fees"
import "lobby-messages"
import "lobby-storage"
import "table-config"
import "table-messages"
import "table-storage"

// The error codes of the lobby (contracts/table.md, Error codes, group 1800).
enum LobbyError {
    OpenTonTooLow = 1800
    NotLobbyTable = 1801
}

// The lobby step of an open (contracts/lobby.md, Terms, Open minimum): it removes 4 expired pending
// opens and sends the deploy message.
// worst path with 256 pending opens: up to 70147 gas (tests/lobby.test.tolk), Acton 1.2.1
const GAS_OPEN_TABLE: int = 71000
// The bits and the cells of the deploy message with the state init and InitTable, less its root
// cell, as the forward fee counts them. Measured 55793 bits and 112 cells (tests/lobby.test.tolk),
// Acton 1.2.1.
const DEPLOY_MESSAGE_BITS: int = 56000
const DEPLOY_MESSAGE_CELLS: int = 115

// The open minimum: 1.5 times the fees of the lobby step and the deploy message, plus the InitTable
// minimum. The InitTable minimum already holds the factor 1.5, so it gets no second factor.
fun openMinimum(): coins {
    val lobbyStep = gasFee(GAS_OPEN_TABLE) + forwardFee(DEPLOY_MESSAGE_BITS, DEPLOY_MESSAGE_CELLS);
    return withSafetyFactor(lobbyStep) + minTonInitTable();
}

// The state init of the GameTable of `tableIndex`: the origin of this lobby and the initial state
// (contracts/lobby.md, Table address).
fun lobbyTableState(tableIndex: int): ContractState {
    return {
        code: gameTableCompiledCode(),
        data: tableInitialRoot({ lobby: contract.getAddress(), tableIndex: tableIndex }),
    };
}

// The address of the GameTable of `tableIndex`. It depends only on the lobby and the index.
fun lobbyTableAddress(tableIndex: int): address {
    return AutoDeployAddress { stateInit: lobbyTableState(tableIndex) }.calculateAddress();
}

// The code of the first failed check of Open a table, steps 2 and 3, or null when all pass.
fun openError(config: TableConfig, value: coins): int? {
    val error = config.firstError();
    if (error != null) {
        return error;
    }
    if (value < openMinimum()) {
        return LobbyError.OpenTonTooLow as int;
    }
    return null;
}

// Reserves the balance from before the message. Sends the rest to the opener with
// TableOpenRefused, also for a non-bounceable open. The mode ignores errors, like returnExcess.
fun refuseOpen(opener: address, queryId: uint64, exitCode: int, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val refusal = createMessage({
        bounce: BounceMode.NoBounce,
        dest: opener,
        value: 0,
        body: TableOpenRefused {
            queryId: queryId,
            exitCode: exitCode,
        },
    });
    refusal.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
}

// Reserves the balance from before the message. Sends the rest with the state init of the GameTable
// of `tableIndex` and the body InitTable with `config`. The deploy is bounceable, so a failed
// deploy comes back.
fun deployTable(config: TableConfig, tableIndex: int, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val deploy = createMessage({
        bounce: BounceMode.Only256BitsOfBody,
        dest: { stateInit: lobbyTableState(tableIndex) },
        value: 0,
        body: InitTable { config: config.toCell() },
    });
    deploy.send(SEND_MODE_CARRY_ALL_BALANCE);
}

// Runs the checks of Open a table. A failed check refuses the open and changes nothing. Else
// removes expired pending opens, takes the next table index, stores a pending open under the
// table address and sends the deploy.
fun handleOpenTable(in: LobbyInMessage, mutate storage: LobbyStorage) {
    val msg = OpenTable.fromSlice(in.body, { throwIfOpcodeDoesNotMatch: 0xFFFF });
    val config = storage.tableConfig(msg.params);
    val error = openError(config, in.valueCoins);
    if (error != null) {
        refuseOpen(in.senderAddress, msg.queryId, error, in.valueCoins);
        return;
    }
    val now = blockchain.now();
    storage.dropExpiredOpens(now);
    val tableIndex = storage.nextTableIndex;
    val pending: PendingOpen = {
        opener: in.senderAddress,
        queryId: msg.queryId,
        tableIndex: tableIndex,
        openedAt: now,
    };
    storage.addPendingOpen(lobbyTableAddress(tableIndex), pending);
    storage.nextTableIndex += 1;
    deployTable(config, tableIndex, in.valueCoins);
}

// Reserves the balance from before the message. Sends the rest to the opener with
// TableDeployBounced. The mode ignores errors, so the send never fails the bounce handler.
fun refundBouncedOpen(pending: PendingOpen, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val refund = createMessage({
        bounce: BounceMode.NoBounce,
        dest: pending.opener,
        value: 0,
        body: TableDeployBounced { queryId: pending.queryId },
    });
    refund.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
}

// A bounce comes from the table address (contracts/lobby.md, Failed deploy). When that address has
// a pending open, removes it from both maps and refunds its opener. Else changes nothing. It reads
// no body and never changes nextTableIndex. After the lookup, no step throws: a throw would lose
// the refund of the opener.
fun handleLobbyBounce(in: LobbyBouncedMessage, mutate storage: LobbyStorage) {
    val found = storage.pendingOpens.get(in.senderAddress);
    if (!found.isFound) {
        return;
    }
    val pending = found.loadValue();
    storage.removePendingOpen(in.senderAddress, pending);
    refundBouncedOpen(pending, in.valueCoins);
}

fun emitTableOpened(queryId: uint64, opener: address?, tableIndex: uint64, table: address) {
    val event = createExternalLogMessage({
        dest: createAddressNone(),
        body: TableOpened {
            queryId: queryId,
            opener: opener,
            tableIndex: tableIndex,
            table: table,
        },
    });
    event.send(SEND_MODE_REGULAR);
}

// Reserves the balance from before the message. Sends the rest to the opener with
// ReturnExcessesBack and the queryId of the open. The mode ignores errors, so a failed refund
// never fails the ready step.
fun returnOpenExcess(pending: PendingOpen, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val excess = createMessage({
        bounce: BounceMode.NoBounce,
        dest: pending.opener,
        value: 0,
        body: ReturnExcessesBack { queryId: pending.queryId },
    });
    excess.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
}

// The steps of Table ready. Only the table address of `tableIndex` passes the check (1801). After
// the check, no step throws. With a pending open, removes it from both maps, sends TableOpened and
// returns the excess to the opener. Else the pending open expired: sends TableOpened with no
// opener and a queryId of 0, and keeps the TON.
fun handleTableReady(in: LobbyInMessage, mutate storage: LobbyStorage) {
    val msg = TableReady.fromSlice(in.body, { throwIfOpcodeDoesNotMatch: 0xFFFF });
    assert (
        in.senderAddress == lobbyTableAddress(msg.tableIndex)
    ) throw LobbyError.NotLobbyTable as int;
    val found = storage.pendingOpens.get(in.senderAddress);
    if (!found.isFound) {
        emitTableOpened(0, null, msg.tableIndex, in.senderAddress);
        return;
    }
    val pending = found.loadValue();
    storage.removePendingOpen(in.senderAddress, pending);
    emitTableOpened(pending.queryId, pending.opener, msg.tableIndex, in.senderAddress);
    returnOpenExcess(pending, in.valueCoins);
}

// An empty body adds TON for the storage fee, also the deploy of the lobby. Else the body must be
// a TableReady or an OpenTable. An unknown opcode throws 0xFFFF.
fun dispatchLobbyMessage(in: LobbyInMessage, mutate storage: LobbyStorage) {
    if (in.body.isEmpty()) {
        return;
    }
    assert (in.body.remainingBitsCount() >= 32) throw 0xFFFF;
    val opcode = in.body.preloadUint(32);
    if (opcode == reflect.serializationPrefixOf<TableReady>().0) {
        handleTableReady(in, mutate storage);
    } else if (opcode == reflect.serializationPrefixOf<OpenTable>().0) {
        handleOpenTable(in, mutate storage);
    } else {
        throw 0xFFFF;
    }
}
