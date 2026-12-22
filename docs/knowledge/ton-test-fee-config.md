# Fee config in TON emulator tests

As researched on 2026-12-20.

This note is a knowledge note. It is not a spec and it binds no code. It records how a test changes the fee config of the emulator: the gas prices (config parameter 21) and the message forward prices (config parameter 25) of the basechain. Two specs need it: `docs/specs/contracts/table.md` for the Acton tests and `docs/specs/demo.md` for the tests of simulated mode on `@ton/sandbox`. When this note and a spec disagree, the spec wins.

## Marks

Each claim has one mark.

- **[READ]**: the researcher read the claim directly in the source code of the tool.
- **[RUN]**: the researcher measured the claim with a test run.
- **[INF]**: the researcher inferred the claim.

The researcher read no online documentation. The evidence is the source code and the test runs.

## Acton 1.2.1

Answer: an Acton test can change the gas prices and the forward prices of the emulator. [READ] [RUN]

Source: the stdlib in the Acton binary (`~/.acton/bin/acton`) and the copy in `contracts/.acton/emulation/config.tolk` and `testing.tolk`. [READ]

### API

- Imports: `import "@acton/emulation/config"` and `import "@acton/emulation/testing"`. [READ]
- `testing.getConfig(): BlockchainConfigMap` reads the current config. [READ]
- `testing.setConfig(config: BlockchainConfigMap): bool` writes the config. The result `false` means that the config failed the validation. [READ]
- `BlockchainConfigMap.getGasPrices(chainType)` and `setGasPrices(prices, chainType)`. `BASECHAIN` selects parameter 21, `MASTERCHAIN` selects parameter 20. [READ]
- `BlockchainConfigMap.getMsgForwardPrices(chainType)` and `setMsgForwardPrices(prices, chainType)`. `BASECHAIN` selects parameter 25, `MASTERCHAIN` selects parameter 24. [READ]
- `getParamRaw(index)` and `setParamRaw(index, data: cell)` read and write one parameter as a raw cell. [READ]
- Structs: [READ]
  - `GasPrices { flatGasLimit, flatGasPrice, other: GasPricesExtended }`. `GasPricesExtended` holds `gasPrice`, `gasLimit`, `specialGasLimit`, `gasCredit`, `blockGasLimit`, `freezeDueLimit` and `deleteDueLimit`.
  - `MsgForwardPrices { lumpPrice, bitPrice, cellPrice, ihrPriceFactor, firstFrac, nextFrac }`.

`testing.setConfig` writes the config to two places in register c7: the packed root (slot 9) and the unpacked parameters (slots 2 to 5, for parameters 20, 21, 24 and 25). So the TVM instructions `GETGASFEE` and `GETFORWARDFEE` read the new prices. [READ]

A contract that calls `calculateGasFee` or `calculateForwardFee` needs `import "@stdlib/gas-payments"`. [READ]

### Example

This test code doubles the gas prices and the forward prices of the basechain:

```tolk
var config = testing.getConfig();
var gp = config.getGasPrices(BASECHAIN);
gp.flatGasPrice *= 2;
gp.other.gasPrice *= 2;
config.setGasPrices(gp, BASECHAIN);
var fp = config.getMsgForwardPrices(BASECHAIN);
fp.lumpPrice *= 2;
fp.bitPrice *= 2;
fp.cellPrice *= 2;
config.setMsgForwardPrices(fp, BASECHAIN);
expect(testing.setConfig(config)).toBeTrue();
```

### Measured values

The researcher ran `acton test` in a throwaway Acton 1.2.1 project with the example above. Each row gives the value before and after the change. [RUN]

| Value | Default config | Doubled prices |
|---|---|---|
| Get method `calculateGasFee(BASECHAIN, 1000)` | 66668 | 133335 |
| Get method `calculateForwardFee(BASECHAIN, 1000, 3)` | 153334 | 306668 |
| Charged gas fee of one transaction (2232 gas in both runs) | 148801 | 297601 |
| Charged forward fee of one sent message | 75468 | 150935 |

- An exact double of 66668 is 133336. The fee rounds up, so the result is 1 nanoton less. [INF]
- The default config sets `gasPrice` 4369067 for each 65536 gas and a flat price of 6667 for 100 gas. This equals 66.667 nanoton for each gas unit. It is the same as `NETWORK_GAS_PRICE_MILLI` in `contracts/tests/helpers/fee-setup.tolk`. [RUN]

### Limits

- `calculateOriginalForwardFee` does not change when the test doubles `lumpPrice`, `bitPrice` and `cellPrice`. It uses only `firstFrac`, and `firstFrac` stays 1499. [RUN]
- The researcher did not test whether a config change stays in effect in a later test. A test that needs the changed prices must call `testing.setConfig` at its start. [INF]
- The import `@acton/emulation/...` needs the entry `acton = ".acton"` in `[import-mappings]` of `contracts/Acton.toml`. The repo has this entry. [READ]

## @ton/sandbox 0.45.0

Answer: a sandbox test can change the gas prices and the forward prices of the simulated chain. [READ] [RUN]

Source: `apps/web/node_modules/@ton/sandbox`. [READ]

### API

- `Blockchain.setConfig(config: BlockchainConfig): void`, with `BlockchainConfig = Cell | 'default' | 'slim'` (`dist/blockchain/Blockchain.d.ts`). `Blockchain.create({ config })` takes the same value. [READ]
- The package exports `loadConfig(cellOrBase64)`. It returns a typed dictionary of the parameters, by parameter number. [READ]
- The package exports `updateConfig(config: Cell, ...params: ConfigParam[]): Cell` (`dist/config/configParser.d.ts`). [READ]
- `setConfig` stores the config as base64. Each run of a `SmartContract` gives `blockchain.configBase64` to the executor. So the TVM reads the new config. [READ]

### Example

```ts
import { Blockchain, loadConfig, updateConfig } from '@ton/sandbox';

const bc = await Blockchain.create();
const cfg = loadConfig(bc.config);
const g = cfg[21].anon0;
const f = cfg[25].anon0;
bc.setConfig(updateConfig(bc.config,
  { ...cfg[21], anon0: { ...g, flat_gas_price: g.flat_gas_price * 2n,
      other: { ...g.other, gas_price: g.other.gas_price * 2n } } },
  { ...cfg[25], anon0: { ...f, lump_price: f.lump_price * 2n,
      bit_price: f.bit_price * 2n, _cell_price: f._cell_price * 2n } }));
```

- The field of the cell price is `_cell_price`, with an underscore. [READ]
- The default parameter 21 has the type `GasLimitsPrices_gas_flat_pfx`. Its field `other` has the type `GasLimitsPrices_gas_prices_ext`. [READ]

### Measured values

The researcher ran a Node script with the example above and one transfer from the treasury. [RUN]

| Value | Default config | Doubled prices |
|---|---|---|
| Gas fee of the transfer | 129134 | 258268 |
| Forward fee of the transfer | 66667 | 133334 |

### Limits

- The researcher did not run a contract that calls `GETGASFEE` in the sandbox. The executor takes the changed config cell, so the researcher expects the instruction to read the new prices. [INF]
- The sandbox in the browser runs the same code path, because the sandbox uses the WASM emulator in both places. [INF]
