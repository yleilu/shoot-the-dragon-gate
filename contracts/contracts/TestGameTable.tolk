// The test build of the table (contracts/test-table.md). Each entry point and each getter calls
// a shared module.
import "getters"
import "handlers"
import "shoe"
import "table-messages"
import "table-storage"
import "test-cards"

contract TestGameTable {
    storage: TestTableStorage
    incomingMessages: TableMessage
}

fun onInternalMessage(in: InMessage) {
    val stored = lazy TestTableStorage.fromCell(contract.getData());
    var state = TableState.fromRoot(contract.getData());
    var sourceState: cell? = stored.nextCards;
    // WIP not final: docs/specs/contracts/test-table.md Shared code, tracked in M1 — no SetNextCards in the union and randomPick in place of queuePick, Task 13 adds them
    val tableIn: TableInMessage = {
        senderAddress: in.senderAddress,
        valueCoins: in.valueCoins,
        body: in.body,
    };
    dispatchTableMessage(tableIn, mutate state, mutate sourceState, randomPick);
    // WIP end: docs/specs/contracts/test-table.md Shared code
    val root = TableStorage.fromState(state);
    val storage: TestTableStorage = {
        config: root.config,
        ledger: root.ledger,
        game: root.game,
        nextCards: sourceState ?? createEmptyCell(),
    };
    contract.setData(storage.toCell());
}

get fun get_upkeep_state(): UpkeepState {
    return getUpkeepState(contract.getData());
}

get fun get_version(): (int, int, int) {
    return getVersion(contract.getData());
}

get fun get_config(): TableConfig {
    return getConfig(contract.getData());
}

get fun get_table_wallet(): address? {
    return getTableWallet(contract.getData());
}

get fun get_ledger(): LedgerView {
    return getLedger(contract.getData());
}

get fun get_balances(): map<address, coins> {
    return getBalances(contract.getData());
}

get fun get_balance(player: address): coins {
    return getBalance(contract.getData(), player);
}

get fun get_seats(): map<uint32, Seat> {
    return getSeats(contract.getData());
}

get fun get_round(): RoundView {
    return getRound(contract.getData());
}

get fun get_shoe(): ShoeView {
    return getShoe(contract.getData());
}

get fun get_withdraws_in_flight(): map<uint64, InFlightWithdraw> {
    return getWithdrawsInFlight(contract.getData());
}
