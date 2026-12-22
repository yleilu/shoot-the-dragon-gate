// The checks of scripts/mint-dgs.tolk on the trace of a mint.
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@wrappers/JettonMinter.gen"
import "@jetton/contracts/messages"
import "@tests/helpers/money-setup"
import "@tests/helpers/table-setup"
import "../scripts/mint-checks"

get fun `test mint-checks hasSuccessfulTx finds the successful transactions of a mint on the jetton master and the new wallet`() {
    val minter = deployJetton();
    val result = mintTo(minter, player(1).address, 100);
    expect(hasSuccessfulTx(result, minter.address)).toBeTrue();
    expect(hasSuccessfulTx(result, minter.getWalletAddress(player(1).address))).toBeTrue();
}

get fun `test mint-checks hasSuccessfulTx finds no successful transaction when the jetton master rejects a mint`() {
    val minter = deployJetton();
    // Player 2 is not the admin, so the jetton master fails with 73 and deploys no wallet.
    val result = minter.sendMintNewJettons(
        player(2).address,
        0,
        player(1).address,
        grams("0.05"),
        {
            queryId: 0,
            jettonAmount: 100,
            transferInitiator: null,
            sendExcessesTo: player(2).address,
            forwardTonAmount: 0,
            forwardPayload: emptyForwardPayload(),
        },
        { value: grams("0.2") },
    );
    expect(result).toHaveFailedTx({ to: minter.address, exitCode: 73 });
    expect(hasSuccessfulTx(result, minter.address)).toBeFalse();
    expect(hasSuccessfulTx(result, minter.getWalletAddress(player(1).address))).toBeFalse();
}
