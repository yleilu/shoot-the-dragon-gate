// Mints DGS from the deploy wallet, the admin of the jetton master, to each recipient.
//
// Usage: acton script scripts/mint-dgs.tolk <jetton master address> <amount in DGS> "[<address 1>, … <address 5>]"
// Acton passes the arguments against the parameters of main(), so the recipients are one array of
// 1 to 5 addresses. With no `--net`, the mint runs in emulation only.

import "@acton/fmt"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/scripts"
import "@acton/testing/assert"
import "@acton/types/array"
import "@wrappers/JettonMinter.gen"
import "@jetton/contracts/messages"
import "@jetton/contracts/storage"
import "mint-checks"

const USAGE = "Usage: acton script scripts/mint-dgs.tolk <jetton master address> <amount in DGS> \"[<address 1>, … <address 5>]\""
// The wallet that deployed the jetton master. It is the admin of the jetton master.
const DEPLOY_WALLET = "deployer"
const MAX_RECIPIENTS = 5
// DGS has 9 decimals.
const NANO_PER_DGS = 1000000000
// The TON of each mint message, and the TON that a new jetton wallet keeps. The excess returns to
// the deploy wallet. The same values as the mint of the console in simulated mode.
const MINT_TON: coins = ton("0.2")
const WALLET_TON: coins = ton("0.05")

// An inline forward payload with no data.
fun emptyForwardPayload(): slice {
    return beginCell().storeUint(0, 1).endCell().beginParse();
}

// The jetton balance of a jetton wallet. 0 while that wallet is not deployed.
fun jettonBalance(wallet: address): int {
    if (!scripts.isContractDeployed(wallet)) {
        return 0;
    }
    val data: JettonWalletDataReply = net.runGetMethod(wallet, "get_wallet_data");
    return data.jettonBalance;
}

fun main(jettonMaster: address, amount: int, recipients: array<address>) {
    if (amount <= 0 || recipients.size() < 1 || recipients.size() > MAX_RECIPIENTS) {
        Assert.fail(USAGE);
    }
    if (!scripts.isContractDeployed(jettonMaster)) {
        Assert.fail(format("No contract at the jetton master address {}", jettonMaster));
    }
    val minter = JettonMinter.fromAddress(jettonMaster);
    val admin = minter.getJettonData().adminAddress;
    if (admin == null) {
        Assert.fail(format("The jetton master {} has no admin, so it mints no DGS", jettonMaster));
    }
    // Only the admin of the jetton master can mint. With `--net`, scripts.wallet() gives the deploy
    // wallet. Without `--net`, it gives a local test wallet that is never the admin, so the
    // emulation sends from the admin address that the jetton master holds.
    val sender = net.isBroadcasting() ? scripts.wallet(DEPLOY_WALLET).address : admin!;
    if (sender != admin!) {
        Assert.fail(
            format("The wallet {} is not the admin {} of the jetton master", sender, admin!),
        );
    }
    recipients.each(fun(to: address) {
        val wallet = minter.getWalletAddress(to);
        // A re-run after a partial run must not mint twice to the same recipient.
        if (jettonBalance(wallet) >= amount * NANO_PER_DGS) {
            println("already minted {} DGS to {}", amount, to);
            return;
        }
        val result = minter.sendMintNewJettons(
            sender,
            0,
            to,
            WALLET_TON,
            {
                queryId: 0,
                jettonAmount: amount * NANO_PER_DGS,
                transferInitiator: null,
                sendExcessesTo: sender,
                forwardTonAmount: 0,
                forwardPayload: emptyForwardPayload(),
            },
            { value: MINT_TON },
        );
        val trace = result.waitForTrace();
        if (trace == null || !hasSuccessfulTx(trace, wallet)) {
            Assert.fail(format("The mint to {} failed", to));
        }
        println("minted {} DGS to {}", amount, to);
    });
}
