// The production table. Each entry point and each getter calls a shared module.
import "getters"
import "handlers"
import "shoe"
import "table-config"
import "table-messages"
import "table-storage"

contract GameTable {
    storage: TableStorage
    incomingMessages: TableMessage
}

fun onInternalMessage(in: InMessage) {
    var state = TableState.fromRoot(contract.getData());
    var sourceState: cell? = null;
    val tableIn: TableInMessage = {
        senderAddress: in.senderAddress,
        valueCoins: in.valueCoins,
        body: in.body,
    };
    dispatchTableMessage(tableIn, mutate state, mutate sourceState, randomPick, tableInitialRoot);
    contract.setData(TableStorage.fromState(state).toCell());
}

fun onBouncedMessage(in: InMessageBounced) {
    var state = TableState.fromRoot(contract.getData());
    val bounce: TableBouncedMessage = {
        senderAddress: in.senderAddress,
        bouncedBody: in.bouncedBody,
    };
    handleTableBounce(bounce, mutate state, tableInitialRoot);
    contract.setData(TableStorage.fromState(state).toCell());
}

get fun get_upkeep_state(): UpkeepState {
    return getUpkeepState(contract.getData());
}

get fun get_version(): (int, int, int) {
    return getVersion(contract.getData());
}

get fun get_origin(): TableOrigin {
    return getOrigin(contract.getData());
}

get fun get_config(): TableConfig? {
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
