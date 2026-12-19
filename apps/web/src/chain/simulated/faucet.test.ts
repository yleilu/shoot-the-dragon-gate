import { describe, expect, test } from 'bun:test';
import { UNIT } from '../../game/format';
import { expectOk, playerOf, startTestChain } from './support';

describe('faucets', () => {
  test('demo#5 the faucet adds 10 TON and 100 DGS to a player wallet', async () => {
    const { chain } = await startTestChain();
    const before = playerOf(chain, 'Bob');

    expectOk('TON faucet', await chain.testControls.faucetTon('Bob'));
    expectOk('DGS faucet', await chain.testControls.faucetDgs('Bob'));

    const after = playerOf(chain, 'Bob');
    expect(after.ton - before.ton).toBeGreaterThan(9_900_000_000n);
    expect(after.dgs - before.dgs).toBe(100n * UNIT);
    expect(chain.messageLog().slice(-2)).toEqual([
      expect.objectContaining({ from: 'operator', to: before.address, ok: true }),
      expect.objectContaining({ from: 'operator', op: 'MintNewJettons', ok: true }),
    ]);
  });

  test('demo#6 the maintainer faucet adds 10 TON to the maintainer wallet', async () => {
    const { chain } = await startTestChain();
    const before = chain.snapshot().maintainer;

    expectOk('maintainer faucet', await chain.testControls.faucetMaintainer());

    const after = chain.snapshot().maintainer;
    expect(after.ton - before.ton).toBeGreaterThan(9_900_000_000n);
    expect(chain.messageLog().at(-1)).toMatchObject({ from: 'operator', to: before.address, ok: true });
  });
});
