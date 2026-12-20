import { Cell } from '@ton/core';
import gameLobby from '../../../contracts/build/GameLobby.json';
import gameTable from '../../../contracts/build/GameTable.json';
import jettonMinter from '../../../contracts/build/JettonMinter.json';
import jettonWallet from '../../../contracts/build/JettonWallet.json';
import testGameTable from '../../../contracts/build/TestGameTable.json';

export type ContractName = 'GameTable' | 'TestGameTable' | 'GameLobby' | 'JettonMinter' | 'JettonWallet';

interface BuildFile {
  readonly code_boc64: string;
  readonly hash: string;
}

const builds: Readonly<Record<ContractName, BuildFile>> = {
  GameTable: gameTable,
  TestGameTable: testGameTable,
  GameLobby: gameLobby,
  JettonMinter: jettonMinter,
  JettonWallet: jettonWallet,
};

/** Returns the code cell of a contract from its Acton build file. */
export const contractCode = (name: ContractName): Cell => Cell.fromBase64(builds[name].code_boc64);

/** Returns the code hash of a contract from its Acton build file, as lowercase hex with no prefix. */
export const buildHash = (name: ContractName): string => builds[name].hash.replace(/^0x/i, '').toLowerCase();
