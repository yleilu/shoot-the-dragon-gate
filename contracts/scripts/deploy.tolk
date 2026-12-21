// Deploys the DGS jetton master and GameLobby (contracts/test-table.md, Deploys). GameLobby deploys
// only GameTable. This script deploys no table and mints no DGS.
//
// Run it through `bun run contracts:deploy -- <maintainer address> [Acton options]`. That command
// reads version.json and sets STDG_VERSION_MAJOR, STDG_VERSION_MINOR and STDG_VERSION_PATCH
// (versioning.md, Contract version, item 1). With no `--net`, the deploy runs in emulation only.

import "@acton/env"
import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@acton/testing/assert"
import "@contracts/lobby-storage"
import "@contracts/table-storage"
import "@wrappers/GameLobby.gen"
import "@wrappers/JettonMinter.gen"
import "@jetton/contracts/messages"

// The wallet that pays for each deploy. It is the admin of the jetton master.
const DEPLOY_WALLET = "deployer"
// The TON that each new contract keeps for its storage fees.
const DEPLOY_TON: coins = ton("0.5")

// The version of the lobby, from the environment that `contracts:deploy` sets.
fun versionFromEnv(): Version {
    val major = env<int>("STDG_VERSION_MAJOR");
    val minor = env<int>("STDG_VERSION_MINOR");
    val patch = env<int>("STDG_VERSION_PATCH");
    if (major == null || minor == null || patch == null) {
        Assert.fail("Set STDG_VERSION_MAJOR, STDG_VERSION_MINOR and STDG_VERSION_PATCH. Run `bun run contracts:deploy` from the repo root: it reads version.json.");
    }
    return {
        major: major,
        minor: minor,
        patch: patch,
    };
}

// Waits for the trace of a deploy, then fails when `contract` has no code.
fun expectDeployed(result: SendResultList, contract: address, name: string) {
    result.waitForTrace();
    if (!scripts.isContractDeployed(contract)) {
        Assert.fail(format("The deploy of {} failed", name));
    }
}

fun main(maintainer: address) {
    val version = versionFromEnv();
    val deployer = scripts.wallet(DEPLOY_WALLET);

    val minter = JettonMinter.fromStorage({
        totalSupply: 0,
        adminAddress: deployer.address,
        nextAdminAddress: null,
        metadata: createEmptyCell(),
    });
    val minterDeploy = createMessage({
        bounce: false,
        value: DEPLOY_TON,
        dest: { workchain: BASECHAIN, stateInit: minter.stateInit! },
        body: TopUpGrams {},
    });
    expectDeployed(net.send(deployer.address, minterDeploy), minter.address, "the jetton master");

    val lobby = GameLobby.fromStorage({
        version: version,
        jettonMaster: minter.address,
        maintainer: maintainer,
        nextTableIndex: 0,
        pendingOpens: createEmptyMap<address, PendingOpen>(),
        openOrder: createEmptyMap<uint64, address>(),
    });
    expectDeployed(
        lobby.deploy(deployer.address, { value: DEPLOY_TON }),
        lobby.address,
        "GameLobby",
    );

    println("lobby: {}", lobby.address);
    println("jetton master: {}", minter.address);
}
