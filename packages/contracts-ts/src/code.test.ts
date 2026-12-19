import { describe, expect, test } from 'bun:test';
import type { Cell } from '@ton/core';
import { GameLobby } from './gen/GameLobby.gen';
import { GameTable } from './gen/GameTable.gen';
import { JettonMinter } from './gen/JettonMinter.gen';
import { JettonWallet } from './gen/JettonWallet.gen';
import { TestGameTable } from './gen/TestGameTable.gen';
import { buildHash, contractCode, type ContractName } from './code';

const wrapperCodes: Readonly<Record<ContractName, Cell>> = {
  GameTable: GameTable.CodeCell,
  TestGameTable: TestGameTable.CodeCell,
  GameLobby: GameLobby.CodeCell,
  JettonMinter: JettonMinter.CodeCell,
  JettonWallet: JettonWallet.CodeCell,
};
const names = Object.keys(wrapperCodes) as ContractName[];

describe('contract code', () => {
  test.each(names)('demo#2 the loaded code of %s has the code hash of the Acton build', (name) => {
    expect(contractCode(name).hash().toString('hex')).toBe(buildHash(name));
  });

  test.each(names)('demo#2 the generated wrapper of %s holds the code of the Acton build', (name) => {
    // A failure means: run `bun run gen` in packages/contracts-ts again.
    expect(wrapperCodes[name].hash().toString('hex')).toBe(buildHash(name));
  });

  test.each(names)('demo#2 the build hash of %s is lowercase hex with no prefix', (name) => {
    expect(buildHash(name)).toMatch(/^[0-9a-f]{64}$/);
  });
});
