// A change of the fee prices of the basechain in a test (docs/knowledge/ton-test-fee-config.md).
import "@acton/emulation/config"
import "@acton/emulation/testing"
import "@acton/testing/expect"

// Multiplies the five prices of config parameters 21 and 25 by `numerator` / `denominator`,
// rounded up: flatGasPrice, gasPrice, lumpPrice, bitPrice and cellPrice. Never changes firstFrac,
// because calculateOriginalForwardFee reads only firstFrac. Call it at the start of a test.
fun scaleFeePrices(numerator: int, denominator: int) {
    var config = testing.getConfig();
    var gas = config.getGasPrices(BASECHAIN);
    gas.flatGasPrice = mulDivCeil(gas.flatGasPrice, numerator, denominator);
    gas.other.gasPrice = mulDivCeil(gas.other.gasPrice, numerator, denominator);
    config.setGasPrices(gas, BASECHAIN);
    var forward = config.getMsgForwardPrices(BASECHAIN);
    forward.lumpPrice = mulDivCeil(forward.lumpPrice, numerator, denominator);
    forward.bitPrice = mulDivCeil(forward.bitPrice, numerator, denominator);
    forward.cellPrice = mulDivCeil(forward.cellPrice, numerator, denominator);
    config.setMsgForwardPrices(forward, BASECHAIN);
    expect(testing.setConfig(config)).toBeTrue();
}
