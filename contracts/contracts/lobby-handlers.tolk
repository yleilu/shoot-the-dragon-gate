// The handler of OpenTable (contracts/lobby.md, Open a table and Table address).
import "@gen/GameTable.code"
import "fees"
import "lobby-messages"
import "lobby-storage"
import "table-config"
import "table-messages"
import "table-storage"

// The error codes of the lobby (contracts/table.md, Error codes, group 1800).
enum LobbyError {
    OpenTonTooLow = 1800
}

// The open minimum: 1.5 times the bound, rounded up to 0.01 TON (see fees.tolk). The bound is the
// fees of the lobby step (it removes 4 expired pending opens and sends the deploy with the state
// init) plus MIN_TON_INIT_TABLE, because the table rejects an InitTable with less TON.
// covers the worst path (tests/lobby.test.tolk): 45053 gas, measured with Acton 1.2.1
const MIN_TON_OPEN_TABLE: coins = ton("0.03")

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
    if (value < MIN_TON_OPEN_TABLE) {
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
fun deployTable(config: TableConfig, tableIndex: int, opener: address, received: coins) {
    reserveToncoinsOnBalance(
        excessReserve(contract.getOriginalBalance(), received),
        RESERVE_MODE_AT_MOST,
    );
    val deploy = createMessage({
        bounce: BounceMode.Only256BitsOfBody,
        dest: { stateInit: lobbyTableState(tableIndex) },
        value: 0,
        body: InitTable {
            config: config.toCell(),
            // WIP not final: docs/specs/contracts/table.md Init, tracked in P1 — the wallet reply returns its excess to sendExcessesTo, not through TableReady
            sendExcessesTo: opener,
            // WIP end: docs/specs/contracts/table.md Init
        },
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
    deployTable(config, tableIndex, in.senderAddress, in.valueCoins);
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

// An empty body adds TON for the storage fee, also the deploy of the lobby. Else the body must
// be an OpenTable. An unknown opcode throws 0xFFFF.
fun dispatchLobbyMessage(in: LobbyInMessage, mutate storage: LobbyStorage) {
    if (in.body.isEmpty()) {
        return;
    }
    handleOpenTable(in, mutate storage);
}
