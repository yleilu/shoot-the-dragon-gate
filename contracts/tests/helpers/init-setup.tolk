// The helpers of the deploy and init tests (contracts/table.md, Start check and Init).
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/table-storage"
import "@wrappers/GameTable.gen"
import "@wrappers/TestGameTable.gen"
import "table-setup"

// Expects that the deploy `result` failed with `exitCode`. The emulator keeps the account active
// after a failed deploy. So a second message must fail with the same code: the bad deploy data
// never starts.
fun expectDeployRejected(result: SendResultList, table: address, exitCode: int) {
    expect(result).toHaveFailedTx({ to: table, exitCode: exitCode });
    val topUp = createMessage({ bounce: true, value: grams("1"), dest: table });
    expect(net.send(player(1).address, topUp)).toHaveFailedTx({ to: table, exitCode: exitCode });
}

// Deploys `state` on both builds directly. Both deploys must fail with 1004 and change nothing.
fun expectStateRejected(state: TableState) {
    val test = testTableOfState(state);
    expectDeployRejected(
        test.deploy(maintainer().address, { value: grams("1") }),
        test.address,
        1004,
    );
    val game = GameTable.fromStorage(TableStorage.fromState(state));
    expectDeployRejected(
        game.deploy(maintainer().address, { value: grams("1") }),
        game.address,
        1004,
    );
}

// Both direct deploys of the options with an empty body must start.
fun expectDeployStarts(opts: TableOptions) {
    val test = newTestTable(opts);
    expect(
        test.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: test.address });
    val game = newGameTable(opts, TEST_SEED);
    expect(
        game.deploy(maintainer().address, { value: grams("1") }),
    ).toHaveSuccessfulTx({ to: game.address });
}

// On both builds, an InitTable from the test lobby with the config of the options fails with
// `exitCode` and changes nothing: the table keeps the initial state.
fun expectInitFails(opts: TableOptions, exitCode: int) {
    deployJetton();
    expectDeployStarts(opts);
    val test = newTestTable(opts);
    val before = test.snapshot();
    val result = sendInitTable(test, testLobby().address, opts.config(), grams("1"));
    expect(result).toHaveFailedTx({ to: test.address, exitCode: exitCode });
    expect(test.snapshot()).toEqual(before);
    val game = newGameTable(opts, TEST_SEED);
    val gameBefore = game.snapshot();
    val gameResult = sendInitTable(game, testLobby().address, opts.config(), grams("1"));
    expect(gameResult).toHaveFailedTx({ to: game.address, exitCode: exitCode });
    expect(game.snapshot()).toEqual(gameBefore);
}

// On both builds, the deploy with an InitTable from the test lobby with the config of the options
// is accepted, and the table stores that config.
fun expectInitStarts(opts: TableOptions) {
    deployJetton();
    val test = newTestTable(opts);
    sendDeployWithInit(test.stateInit!, opts.config());
    expect(test.getConfig()!).toEqual(opts.config());
    val game = newGameTable(opts, TEST_SEED);
    sendDeployWithInit(game.stateInit!, opts.config());
    expect(game.getConfig()!).toEqual(opts.config());
}
