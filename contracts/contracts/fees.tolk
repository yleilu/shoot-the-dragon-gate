import "@jetton/contracts/messages"
// The minimum TON of each message and the excess return (contracts/table.md, Gas and fees).
import "table-errors"
import "table-messages"

// provisional, not measured: Task 27 measures the worst path
const MIN_TON_JOIN: coins = ton("0.1")
// provisional, not measured: Task 27 measures the worst path
const MIN_TON_LEAVE: coins = ton("0.1")
// provisional, not measured: Task 27 measures the worst path
const MIN_TON_SHOOT: coins = ton("0.1")
// provisional, not measured: Task 27 measures the worst path
const MIN_TON_PASS: coins = ton("0.1")
// provisional, not measured: Task 27 measures the worst path
const MIN_TON_TIMEOUT: coins = ton("0.1")

// Throws 1100 NotEnoughTon when the message carries less than `minimum`.
fun requireTon(in: TableInMessage, minimum: coins) {
    assert (in.valueCoins >= minimum) throw TableError.NotEnoughTon as int;
}

// Reserves the balance from before the message. Sends the rest to `payer` with
// ReturnExcessesBack. `received` is the TON of the message. The mode ignores errors, so a failed
// excess never fails the action.
fun returnExcess(payer: address, received: coins) {
    reserveToncoinsOnBalance(contract.getOriginalBalance() - received, RESERVE_MODE_AT_MOST);
    val excess = createMessage({
        bounce: BounceMode.NoBounce,
        dest: payer,
        value: 0,
        body: ReturnExcessesBack { queryId: 0 },
    });
    excess.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
}
