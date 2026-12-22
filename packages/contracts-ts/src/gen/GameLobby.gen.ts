// AUTO-GENERATED, do not edit
// It's a TypeScript wrapper for a GameLobby contract in Tolk.
/* eslint-disable */

import * as c from '@ton/core';
import { beginCell, ContractProvider, Sender, SendMode } from '@ton/core';

// ————————————————————————————————————————————
//   predefined types and functions
//

type StoreCallback<T> = (obj: T, b: c.Builder) => void
type LoadCallback<T> = (s: c.Slice) => T

export type CellRef<T> = {
    ref: T
}

function makeCellFrom<T>(self: T, storeFn_T: StoreCallback<T>): c.Cell {
    let b = beginCell();
    storeFn_T(self, b);
    return b.endCell();
}

function loadAndCheckPrefix32(s: c.Slice, expected: number, structName: string): void {
    let prefix = s.loadUint(32);
    if (prefix !== expected) {
        throw new Error(`Incorrect prefix for '${structName}': expected 0x${expected.toString(16).padStart(8, '0')}, got 0x${prefix.toString(16).padStart(8, '0')}`);
    }
}

function lookupPrefix(s: c.Slice, expected: number, prefixLen: number): boolean {
    return s.remainingBits >= prefixLen && s.preloadUint(prefixLen) === expected;
}

function throwNonePrefixMatch(fieldPath: string): never {
    throw new Error(`Incorrect prefix for '${fieldPath}': none of variants matched`);
}

function storeCellRef<T>(cell: CellRef<T>, b: c.Builder, storeFn_T: StoreCallback<T>): void {
    let b_ref = c.beginCell();
    storeFn_T(cell.ref, b_ref);
    b.storeRef(b_ref.endCell());
}

function loadCellRef<T>(s: c.Slice, loadFn_T: LoadCallback<T>): CellRef<T> {
    let s_ref = s.loadRef().beginParse();
    return { ref: loadFn_T(s_ref) };
}

function storeTolkNullable<T>(v: T | null, b: c.Builder, storeFn_T: StoreCallback<T>): void {
    if (v === null) {
        b.storeUint(0, 1);
    } else {
        b.storeUint(1, 1);
        storeFn_T(v, b);
    }
}

function createDictionaryValue<V>(loadFn_V: LoadCallback<V>, storeFn_V: StoreCallback<V>): c.DictionaryValue<V> {
    return {
        serialize(self: V, b: c.Builder) {
            storeFn_V(self, b);
        },
        parse(s: c.Slice): V {
            const value = loadFn_V(s);
            s.endParse();
            return value;
        }
    }
}

// ————————————————————————————————————————————
//   parse get methods result from a TVM stack
//

class StackReader {
    constructor(private tuple: c.TupleItem[]) {
    }

    static fromGetMethod(expectedN: number, getMethodResult: { stack: c.TupleReader }): StackReader {
        let tuple = [] as c.TupleItem[];
        while (getMethodResult.stack.remaining) {
            tuple.push(getMethodResult.stack.pop());
        }
        if (tuple.length !== expectedN) {
            throw new Error(`expected ${expectedN} stack width, got ${tuple.length}`);
        }
        return new StackReader(tuple);
    }

    private popExpecting<ItemT>(itemType: string): ItemT {
        const item = this.tuple.shift();
        if (item?.type === itemType) {
            return item as ItemT;
        }
        throw new Error(`not '${itemType}' on a stack`);
    }

    private popCellLike(): c.Cell {
        const item = this.tuple.shift();
        if (item && (item.type === 'cell' || item.type === 'slice' || item.type === 'builder')) {
            return item.cell;
        }
        throw new Error(`not cell/slice on a stack`);
    }

    readBigInt(): bigint {
        return this.popExpecting<c.TupleItemInt>('int').value;
    }

    readBoolean(): boolean {
        return this.popExpecting<c.TupleItemInt>('int').value !== 0n;
    }

    readCell(): c.Cell {
        return this.popCellLike();
    }

    readSlice(): c.Slice {
        return this.popCellLike().beginParse();
    }

    readDictionary<K extends c.DictionaryKeyTypes, V>(keySerializer: c.DictionaryKey<K>, valueSerializer: c.DictionaryValue<V>): c.Dictionary<K, V> {
        if (this.tuple[0].type === 'null') {
            this.tuple.shift();
            return c.Dictionary.empty<K, V>(keySerializer, valueSerializer);
        }
        return c.Dictionary.loadDirect<K, V>(keySerializer, valueSerializer, this.readCell());
    }
}

// ————————————————————————————————————————————
//   auto-generated serializers to/from cells
//

type coins = bigint

type uint8 = bigint
type uint16 = bigint
type uint32 = bigint
type uint64 = bigint

/**
 > struct TableParams {
 >     blind: coins
 >     turnTime: uint32
 >     deckCount: uint8
 >     minPlayers: uint8
 >     maxSeats: uint8
 > }
 */
export interface TableParams {
    readonly $: 'TableParams'
    blind: coins
    turnTime: uint32
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

export const TableParams = {
    create(args: {
        blind: coins
        turnTime: uint32
        deckCount: uint8
        minPlayers: uint8
        maxSeats: uint8
    }): TableParams {
        return {
            $: 'TableParams',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableParams {
        return {
            $: 'TableParams',
            blind: s.loadCoins(),
            turnTime: s.loadUintBig(32),
            deckCount: s.loadUintBig(8),
            minPlayers: s.loadUintBig(8),
            maxSeats: s.loadUintBig(8),
        }
    },
    store(self: TableParams, b: c.Builder): void {
        b.storeCoins(self.blind);
        b.storeUint(self.turnTime, 32);
        b.storeUint(self.deckCount, 8);
        b.storeUint(self.minPlayers, 8);
        b.storeUint(self.maxSeats, 8);
    },
    toCell(self: TableParams): c.Cell {
        return makeCellFrom<TableParams>(self, TableParams.store);
    }
}

/**
 > struct (0x51c813df) OpenTable {
 >     queryId: uint64
 >     params: TableParams
 > }
 */
export interface OpenTable {
    readonly $: 'OpenTable'
    queryId: uint64
    params: TableParams
}

export const OpenTable = {
    PREFIX: 0x51c813df,

    create(args: {
        queryId: uint64
        params: TableParams
    }): OpenTable {
        return {
            $: 'OpenTable',
            ...args
        }
    },
    fromSlice(s: c.Slice): OpenTable {
        loadAndCheckPrefix32(s, 0x51c813df, 'OpenTable');
        return {
            $: 'OpenTable',
            queryId: s.loadUintBig(64),
            params: TableParams.fromSlice(s),
        }
    },
    store(self: OpenTable, b: c.Builder): void {
        b.storeUint(0x51c813df, 32);
        b.storeUint(self.queryId, 64);
        TableParams.store(self.params, b);
    },
    toCell(self: OpenTable): c.Cell {
        return makeCellFrom<OpenTable>(self, OpenTable.store);
    }
}

/**
 > struct (0xb1fa99ab) TableReady {
 >     tableIndex: uint64
 > }
 */
export interface TableReady {
    readonly $: 'TableReady'
    tableIndex: uint64
}

export const TableReady = {
    PREFIX: 0xb1fa99ab,

    create(args: {
        tableIndex: uint64
    }): TableReady {
        return {
            $: 'TableReady',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableReady {
        loadAndCheckPrefix32(s, 0xb1fa99ab, 'TableReady');
        return {
            $: 'TableReady',
            tableIndex: s.loadUintBig(64),
        }
    },
    store(self: TableReady, b: c.Builder): void {
        b.storeUint(0xb1fa99ab, 32);
        b.storeUint(self.tableIndex, 64);
    },
    toCell(self: TableReady): c.Cell {
        return makeCellFrom<TableReady>(self, TableReady.store);
    }
}

/**
 > struct (0xaaa28c5e) TableOpened {
 >     queryId: uint64
 >     opener: address?
 >     tableIndex: uint64
 >     table: address
 > }
 */
export interface TableOpened {
    readonly $: 'TableOpened'
    queryId: uint64
    opener: c.Address | null
    tableIndex: uint64
    table: c.Address
}

export const TableOpened = {
    PREFIX: 0xaaa28c5e,

    create(args: {
        queryId: uint64
        opener: c.Address | null
        tableIndex: uint64
        table: c.Address
    }): TableOpened {
        return {
            $: 'TableOpened',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableOpened {
        loadAndCheckPrefix32(s, 0xaaa28c5e, 'TableOpened');
        return {
            $: 'TableOpened',
            queryId: s.loadUintBig(64),
            opener: s.loadMaybeAddress(),
            tableIndex: s.loadUintBig(64),
            table: s.loadAddress(),
        }
    },
    store(self: TableOpened, b: c.Builder): void {
        b.storeUint(0xaaa28c5e, 32);
        b.storeUint(self.queryId, 64);
        b.storeAddress(self.opener);
        b.storeUint(self.tableIndex, 64);
        b.storeAddress(self.table);
    },
    toCell(self: TableOpened): c.Cell {
        return makeCellFrom<TableOpened>(self, TableOpened.store);
    }
}

/**
 > struct (0x807324c9) TableOpenRefused {
 >     queryId: uint64
 >     exitCode: uint16
 > }
 */
export interface TableOpenRefused {
    readonly $: 'TableOpenRefused'
    queryId: uint64
    exitCode: uint16
}

export const TableOpenRefused = {
    PREFIX: 0x807324c9,

    create(args: {
        queryId: uint64
        exitCode: uint16
    }): TableOpenRefused {
        return {
            $: 'TableOpenRefused',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableOpenRefused {
        loadAndCheckPrefix32(s, 0x807324c9, 'TableOpenRefused');
        return {
            $: 'TableOpenRefused',
            queryId: s.loadUintBig(64),
            exitCode: s.loadUintBig(16),
        }
    },
    store(self: TableOpenRefused, b: c.Builder): void {
        b.storeUint(0x807324c9, 32);
        b.storeUint(self.queryId, 64);
        b.storeUint(self.exitCode, 16);
    },
    toCell(self: TableOpenRefused): c.Cell {
        return makeCellFrom<TableOpenRefused>(self, TableOpenRefused.store);
    }
}

/**
 > struct (0xad4ae6b5) TableDeployBounced {
 >     queryId: uint64
 > }
 */
export interface TableDeployBounced {
    readonly $: 'TableDeployBounced'
    queryId: uint64
}

export const TableDeployBounced = {
    PREFIX: 0xad4ae6b5,

    create(args: {
        queryId: uint64
    }): TableDeployBounced {
        return {
            $: 'TableDeployBounced',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableDeployBounced {
        loadAndCheckPrefix32(s, 0xad4ae6b5, 'TableDeployBounced');
        return {
            $: 'TableDeployBounced',
            queryId: s.loadUintBig(64),
        }
    },
    store(self: TableDeployBounced, b: c.Builder): void {
        b.storeUint(0xad4ae6b5, 32);
        b.storeUint(self.queryId, 64);
    },
    toCell(self: TableDeployBounced): c.Cell {
        return makeCellFrom<TableDeployBounced>(self, TableDeployBounced.store);
    }
}

/**
 > struct PendingOpen {
 >     opener: address
 >     queryId: uint64
 >     tableIndex: uint64
 >     openedAt: uint32
 > }
 */
export interface PendingOpen {
    readonly $: 'PendingOpen'
    opener: c.Address
    queryId: uint64
    tableIndex: uint64
    openedAt: uint32
}

export const PendingOpen = {
    create(args: {
        opener: c.Address
        queryId: uint64
        tableIndex: uint64
        openedAt: uint32
    }): PendingOpen {
        return {
            $: 'PendingOpen',
            ...args
        }
    },
    fromSlice(s: c.Slice): PendingOpen {
        return {
            $: 'PendingOpen',
            opener: s.loadAddress(),
            queryId: s.loadUintBig(64),
            tableIndex: s.loadUintBig(64),
            openedAt: s.loadUintBig(32),
        }
    },
    store(self: PendingOpen, b: c.Builder): void {
        b.storeAddress(self.opener);
        b.storeUint(self.queryId, 64);
        b.storeUint(self.tableIndex, 64);
        b.storeUint(self.openedAt, 32);
    },
    toCell(self: PendingOpen): c.Cell {
        return makeCellFrom<PendingOpen>(self, PendingOpen.store);
    }
}

/**
 > struct LobbyStorage {
 >     version: Version
 >     jettonMaster: address
 >     maintainer: address
 >     nextTableIndex: uint64
 >     pendingOpens: map<address, PendingOpen>
 >     openOrder: map<uint64, address>
 > }
 */
export interface LobbyStorage {
    readonly $: 'LobbyStorage'
    version: Version
    jettonMaster: c.Address
    maintainer: c.Address
    nextTableIndex: uint64
    pendingOpens: c.Dictionary<c.Address, PendingOpen>
    openOrder: c.Dictionary<uint64, c.Address>
}

export const LobbyStorage = {
    create(args: {
        version: Version
        jettonMaster: c.Address
        maintainer: c.Address
        nextTableIndex: uint64
        pendingOpens: c.Dictionary<c.Address, PendingOpen>
        openOrder: c.Dictionary<uint64, c.Address>
    }): LobbyStorage {
        return {
            $: 'LobbyStorage',
            ...args
        }
    },
    fromSlice(s: c.Slice): LobbyStorage {
        return {
            $: 'LobbyStorage',
            version: Version.fromSlice(s),
            jettonMaster: s.loadAddress(),
            maintainer: s.loadAddress(),
            nextTableIndex: s.loadUintBig(64),
            pendingOpens: c.Dictionary.load<c.Address, PendingOpen>(c.Dictionary.Keys.Address(), createDictionaryValue<PendingOpen>(PendingOpen.fromSlice, PendingOpen.store), s),
            openOrder: c.Dictionary.load<uint64, c.Address>(c.Dictionary.Keys.BigUint(64), createDictionaryValue<c.Address>(
                (s) => s.loadAddress(),
                (v,b) => b.storeAddress(v)
            ), s),
        }
    },
    store(self: LobbyStorage, b: c.Builder): void {
        Version.store(self.version, b);
        b.storeAddress(self.jettonMaster);
        b.storeAddress(self.maintainer);
        b.storeUint(self.nextTableIndex, 64);
        b.storeDict<c.Address, PendingOpen>(self.pendingOpens, c.Dictionary.Keys.Address(), createDictionaryValue<PendingOpen>(PendingOpen.fromSlice, PendingOpen.store));
        b.storeDict<uint64, c.Address>(self.openOrder, c.Dictionary.Keys.BigUint(64), createDictionaryValue<c.Address>(
            (s) => s.loadAddress(),
            (v,b) => b.storeAddress(v)
        ));
    },
    toCell(self: LobbyStorage): c.Cell {
        return makeCellFrom<LobbyStorage>(self, LobbyStorage.store);
    }
}

/**
 > struct (0xd53276db) ReturnExcessesBack {
 >     queryId: uint64
 > }
 */
export interface ReturnExcessesBack {
    readonly $: 'ReturnExcessesBack'
    queryId: uint64
}

export const ReturnExcessesBack = {
    PREFIX: 0xd53276db,

    create(args: {
        queryId: uint64
    }): ReturnExcessesBack {
        return {
            $: 'ReturnExcessesBack',
            ...args
        }
    },
    fromSlice(s: c.Slice): ReturnExcessesBack {
        loadAndCheckPrefix32(s, 0xd53276db, 'ReturnExcessesBack');
        return {
            $: 'ReturnExcessesBack',
            queryId: s.loadUintBig(64),
        }
    },
    store(self: ReturnExcessesBack, b: c.Builder): void {
        b.storeUint(0xd53276db, 32);
        b.storeUint(self.queryId, 64);
    },
    toCell(self: ReturnExcessesBack): c.Cell {
        return makeCellFrom<ReturnExcessesBack>(self, ReturnExcessesBack.store);
    }
}

/**
 > struct (0x2e0e02c5) InitTable {
 >     config: Cell<TableConfig>
 > }
 */
export interface InitTable {
    readonly $: 'InitTable'
    config: CellRef<TableConfig>
}

export const InitTable = {
    PREFIX: 0x2e0e02c5,

    create(args: {
        config: CellRef<TableConfig>
    }): InitTable {
        return {
            $: 'InitTable',
            ...args
        }
    },
    fromSlice(s: c.Slice): InitTable {
        loadAndCheckPrefix32(s, 0x2e0e02c5, 'InitTable');
        return {
            $: 'InitTable',
            config: loadCellRef<TableConfig>(s, TableConfig.fromSlice),
        }
    },
    store(self: InitTable, b: c.Builder): void {
        b.storeUint(0x2e0e02c5, 32);
        storeCellRef<TableConfig>(self.config, b, TableConfig.store);
    },
    toCell(self: InitTable): c.Cell {
        return makeCellFrom<InitTable>(self, InitTable.store);
    }
}

/**
 > struct Version {
 >     major: uint16
 >     minor: uint16
 >     patch: uint16
 > }
 */
export interface Version {
    readonly $: 'Version'
    major: uint16
    minor: uint16
    patch: uint16
}

export const Version = {
    create(args: {
        major: uint16
        minor: uint16
        patch: uint16
    }): Version {
        return {
            $: 'Version',
            ...args
        }
    },
    fromSlice(s: c.Slice): Version {
        return {
            $: 'Version',
            major: s.loadUintBig(16),
            minor: s.loadUintBig(16),
            patch: s.loadUintBig(16),
        }
    },
    store(self: Version, b: c.Builder): void {
        b.storeUint(self.major, 16);
        b.storeUint(self.minor, 16);
        b.storeUint(self.patch, 16);
    },
    toCell(self: Version): c.Cell {
        return makeCellFrom<Version>(self, Version.store);
    }
}

/**
 > struct TableConfig {
 >     version: Version
 >     jettonMaster: address
 >     maintainer: address
 >     blind: coins
 >     turnTime: uint32
 >     deckCount: uint8
 >     minPlayers: uint8
 >     maxSeats: uint8
 > }
 */
export interface TableConfig {
    readonly $: 'TableConfig'
    version: Version
    jettonMaster: c.Address
    maintainer: c.Address
    blind: coins
    turnTime: uint32
    deckCount: uint8
    minPlayers: uint8
    maxSeats: uint8
}

export const TableConfig = {
    create(args: {
        version: Version
        jettonMaster: c.Address
        maintainer: c.Address
        blind: coins
        turnTime: uint32
        deckCount: uint8
        minPlayers: uint8
        maxSeats: uint8
    }): TableConfig {
        return {
            $: 'TableConfig',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableConfig {
        return {
            $: 'TableConfig',
            version: Version.fromSlice(s),
            jettonMaster: s.loadAddress(),
            maintainer: s.loadAddress(),
            blind: s.loadCoins(),
            turnTime: s.loadUintBig(32),
            deckCount: s.loadUintBig(8),
            minPlayers: s.loadUintBig(8),
            maxSeats: s.loadUintBig(8),
        }
    },
    store(self: TableConfig, b: c.Builder): void {
        Version.store(self.version, b);
        b.storeAddress(self.jettonMaster);
        b.storeAddress(self.maintainer);
        b.storeCoins(self.blind);
        b.storeUint(self.turnTime, 32);
        b.storeUint(self.deckCount, 8);
        b.storeUint(self.minPlayers, 8);
        b.storeUint(self.maxSeats, 8);
    },
    toCell(self: TableConfig): c.Cell {
        return makeCellFrom<TableConfig>(self, TableConfig.store);
    }
}

// ————————————————————————————————————————————
//    class GameLobby
//

interface ExtraSendOptions {
    bounce?: boolean                    // default: false
    sendMode?: SendMode                 // default: SendMode.PAY_GAS_SEPARATELY
    extraCurrencies?: c.ExtraCurrency   // default: empty dict
}

interface DeployedAddrOptions {
    workchain?: number                  // default: 0 (basechain)
    toShard?: { fixedPrefixLength: number; closeTo: c.Address }
    overrideContractCode?: c.Cell
}

function calculateDeployedAddress(code: c.Cell, data: c.Cell, options: DeployedAddrOptions): c.Address {
    const stateInitCell = beginCell().store(c.storeStateInit({
        code,
        data,
        splitDepth: options.toShard?.fixedPrefixLength,
        special: null,
        libraries: null,
    })).endCell();

    let addrHash = stateInitCell.hash();
    if (options.toShard) {
        const shardDepth = options.toShard.fixedPrefixLength;
        addrHash = beginCell()
            .storeBits(new c.BitString(options.toShard.closeTo.hash, 0, shardDepth))
            .storeBits(new c.BitString(stateInitCell.hash(), shardDepth, 256 - shardDepth))
            .endCell()
            .beginParse().loadBuffer(32);
    }

    return new c.Address(options.workchain ?? 0, addrHash);
}

export class GameLobby implements c.Contract {
    static CodeCell = c.Cell.fromBase64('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zMntVAH+MFcjVH3LVH3LVH3LVH3K8ARu8uSwcC6AIPSGb6UykQGbAaRRH4Ag9HxvpTLoMFYVufLksiFWE4EBC/QKb6GT+gDRkjBw4lYZvvLks4IIB7iQcPg2c6m2ACG78uRMIcj6Us+EIFQg34Ag9EMspIsCyM+HIM6CEETzh7bPC4FSMFUD0NcsItONfqSPXdcsJYwundTjDxEdER4RHREcER0RHBEbERwRGwkRGwkREBEaERAREBEZERAREBEYERAREBEXERAREBEWERAREBEVERAREBEUERAREBETERAREBESERAREBERERBVCOMNWFlaAv5bVxVXE18DVxFXEVcRVxFXEVcRVxFXEQdWFMcF8uPwERDy0/ERE9csIXBwFizyv9TR0NMP0w/TD/pI+kj6ANMf0wfTB9MH0SLBAZF/lSLCD8MA4pOBA+jjDiBukvLw4TCBZZBw+DaBAWxxAXD4OKCBD6Bw+DaggQFscQFw+Digfn8AYAoRGAoJERcJAREWAQcRFQcGERQGBRETBRESAxERAwIREAIQSxCKECkQSBBHRgVAEwHe+lIeyx/JcPsAJZFwjh5wIYAg9IZvpTKRAZsBpFESgCD0fG+lMugwVha6wwDikzJXIeMN+CdvEFAMoXC2CXL7AsjPhQgBESAB+lKNBoAAAAAAAAAAAAAAAAAAapk7bYAAAAAAAAAAQM8WyYEAgvsAVgH2ESARIREgER8RIREfER0RHhEdERwRHREcERsRHBEbERoRGxEaERkRGhEZERgRGREYERcRGBEXERYRFxEWERURFhEVERQRFREUDREhDVWwESLwBjARHhEfER4RHREeER0LER0LERIRHBESERIRGxESERIRGhESERIRGRESVwBMERIRGBESERIRFxESERIRFhESERIRFRESERIRFBESERIRExESVQkB/jAG8uUUU52AIPQO8on6SNIA0gDTATHRUyTHBfLlFfgjUAq58uUWESTXLCWMLp3U8r/6ANMAAZLTAJJtAeLRIVYcvvLleCFWFbvy5XkiVhaBAQv0Cm+hk/oA0ZIwcOIsgA2pCCyADakIunNy4wQjqL7y5XorgA2pCCuADakIuiBbAyjXLCNyE9jUjwnXLCJ34mB04w/jDWNkZQP4MFcjVH3LVH3LVH3LVH3K8AQgbvLUsYIIB9fQcPg2c6m2ACK78uRMJsMAlVOgusMAkXDiIOMAD4Ag9FswiwLIz4cgzoIQMqrT788LgVIw+lLPhIDJcPsADpMyVyHjDfgnbxCicLYJcvsCyM+FCAERIAH6UonPFsmBAIL7AHl6ewT6s5F/lSFus8MA4vLle4IICTdgcPg2c6m2ACW78uRMVGiIK9oyIaoBrhmhCaUNgA2pCAyADakIIYANqQhT0bqOM1PRtghQ4rYJU9G6kX+VU9C6wwDills7cyKqAI4VUtK8lBy5wwCTMDtw4pNxIqOSciLi4uMNIML/4w8kVhdcXV5fAFAxUwy6ljA7dCKnA44aUAy8IW6zlSHAAMMAkXDikbPek3Eio5JyIuLiAGokVhiBAQv0Cm+hk/oA0ZIwcOIhoSCdyAH6AlJSERmBAQv0QZswUkARGIEBC/RZMOIRFlYXoABYIKMRF1YXoSVWGYEBC/QKb6GT+gDRkjBw4gERGKDIAfoCUlIRGYEBC/RBERYB/IEBC/QKb6GT+gDRkjBw4osCyM+Td4t1UlJw+lJY+gLPhUDJyM+HIBLOcc8LYczJcPsAiwLIz4cgzoIIfOQ5zwuBIfoCyXD7ACTI+lIBESgBygAbygDPhIACEREdgCD0Q21tbW1wERAZbeMEERi2C4sCyM+QnjJsglYSzws/F2AB/vpSHcsCLW6UPQzPgZXPgx3LB+JWF26WVxcRFs+BmM+DAREXAcsA4gEREfoCUAn6AsnIz4cgEs5xzwthzMkq+wAQahCcEIsQZxBtBRESBRBNECNMvVYiVhnwBSKOFlNqgCD0DvKJ+kjSADHSADHTATHRU4STbShw4osCyM+HIM5hAf6CEKTGkNXPC4ESyz8S+lTLH8lw+wARIBEhESARHxEhER8RHREeER0RHBEdERwRGxEcERsRGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQRERESEREREREiERENESENVRoRIvAGMPgnbxABESChcLYJYgBkcvsCyM+FCAERIAH6Uo0GgAAAAAAAAAAAAAAAAABqmTttgAAAAAAAAABAzxbJgQCC+wAB/jA4OCBWGccF8uUZESHXLCJ34mB08r/TP9EEwwCVUTi6wwCSM3Di8uUY+CNQBL7y5ReCCAfT6HD4NnOptgAlu/LkTFNZgCD0DvKJ+kjSANIA0wHRpG1tbW1wbW2LAsjPkJ4ybIJWE88LP1LA+lLPh0AjbpQzAs+Blc+DE8sH4iFmBPwxMwLXLCJlQe5Ej2DXLCObFoTkjscwVhIgbrOUxwXDAJJbcOLy5kARINcsI5sWhOTyv9M/MfoA+lAwIG6OHDBXIIsCyM+HIM6CEFXECrPPC4EBESD6Aslw+wDjDuMODhEeDgoRGwoODQoMUPvjDQ4RHg4NER0NDREcDQ0RGw1rbG1uA/4wODhXIQPy5RRTaoAg9A7yifpI0gDSANMBMdEiViPHBfLlFfgjUAe58uUWgggIEmhw+DZzqbYAKLvy5EwhyPpSygAVygDPhIBAe4Ag9ENtbW1tcG1tiwLIz5CeMmyCL88LPxv6Us+GwCJulGwSz4GVz4MSywfiIW6TMc+B4w6JdXZ3A/5ukzHPgZTPg8sA4s+EAsnIz4cgEs5xzwthzMkh+wAlwgGOJDU1NVC/gCD0WzCLAsjPhyDOghAyqtPvzwuBFfpSz4aAySH7AI4VCMj6UhfKABXKABPLAUC/gCD0Q1Aj4hA6EJwQixA3EGwQXVUSDFYRVhnwBSKTbShw4w2LAsiJZ3JoACxTaoAg9A7yifpI0gAx0gAx0wEx0VOEAv7PFs6CEKTGkNXPC4ESyz8S+lTLH8lw+wARIBEhESARHxEhER8RHREeER0RHBEdERwRGxEcERsRGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQNESENEKxVGQERIQHwBjD4J28QAREgoXC2CXL7AsiJaWoAAUIAWs8WAREgAfpSjQaAAAAAAAAAAAAAAAAAAGqZO22AAAAAAAAAAEDPFsmBAIL7AAH8IFYSgQEL9ApvoZP6ANGSMHDiIqAgwgCfyAH6AlEQEROBAQv0QRERkTDiUfGgiwLIz5HIssaCVhEB+lJQA/oCycjPhyATznHPC2ESzMlw+wAuVhGBAQv0Cm+hk/oA0ZIwcOKLAsjPk3eLdVJWEQH6Ulj6As+EQMnIz4cgEs5xbwH61ywmi5qgBDGUhA/y8OFWGccF8uZBVhFu8uZCESDXLCaLmqAE8r/TPzH6UPQEMdEgbo5IVxFWEIsCyM+HIM6CEDjVFzTPC4EBERIB+lLJcPsA+CdvEAERIKFwtgly+wLIz4UIVh4B+lKCELH6mavPC45WHc8LP8mDBvsA4w1wAfowVHy6VHy6VHy6VHy58ARu8uXcESHXLCJlQe5E8r/6ANFWIVYSgQEL9ApvoZP6ANGSMHDiIb7y5d1WEiBu8tXeViL6RDDy1d+CAOKQcPg2gQKIcQFw+DiggRtYcPg2oIEZboAMAXD4OKCBF3Bw+Dagc6m2ACO78uRMBRETBXEAhhEZERoRGREYERkRGBEXERgRFxEWERcRFhEVERYRFREUERURFBETERQRExESERMREhERERIREREQEREREB8QrQsMVYAAjM8LYczJcPsA+CdvEAERIaFwtgly+wLIz4UIHvpSjQaAAAAAAAAAAAAAAAAAAGqZO22AAAAAAAAAAEDPFsmBAIL7AAwRHgwABjBXHwL+BBESBAMREQMCERACUP74IxEgViDwAVYjJoEBC/QKb6GT+gDRkjBw4lYRoSCeyAH6AgFWJFAHgQEL9EGbMFYjUAaBAQv0WTDiAlYQoCGkViRWEgHI+lIB+gIBESIByx9UICeAQPRDiwLIz5JwIDueViUB+lJWEvoCI88LP8nIiXJzAAHIAf7PFhLOcc8LYczJcPsAViMjgQEL9ApvoZP6ANGSMHDiiwLIz5N3i3VSViYB+lJY+gLPhcDJyM+HIBLOcc8LYczJcPsA+CdvEAEREqFwtgly+wJtiwRWJMjPkD4p+pYUyz8BERL6AhL6UgERIwH6VAERIgH0AM+EIB7OycjPhYgddAAa+lJxzwtuHMzJgwb7AAAIz4PLAAACAAH0zxbJyM+HIBnOcc8LYRjMySf7ABBKEJwQixBHEDZFE0BMHVYRVhnwBSKOFlNqgCD0DvKJ+kjSADHSADHTATHRU4STbShw4osCyM+HIM6CEKTGkNXPC4ESyz8S+lTLH8lw+wARIBEhESARHxEhER8RHREeER0RHBEdERx4APARGxEcERsRGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQNESENVRoRIfAGMPgnbxABESChcLYJcvsCyM+FCAERIAH6Uo0GgAAAAAAAAAAAAAAAAABqmTttgAAAAAAAAABAzxbJgQCC+wAAqDc3Nzc3bW1tbXBtbYsCyM+QnjJsglYQzws/UuD6Us+HwCNulDMCz4GVz4MTywfiIW6TMc+BlM+DywDiz4QCycjPhyASznHPC2HMySH7ABBLEDpJhwH4EK0QnBCLEH0QbBBbEE0QPEvcVhFWGfAFIo4WU2qAIPQO8on6SNIAMdIAMdMBMdFThJNtKHDiiwLIz4cgzoIQpMaQ1c8LgRLLPxL6VMsfyXD7ABEgESERIBEfESERHxEdER4RHREcER0RHBEbERwRGxEaERsRGhEZERoRGXwAMwAAAAAAAAAAAAAAAAABqmTttgAAAAAAAAABAfQRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQNESENEKwQmxCKEHkQaBBXEEYQNUAUESIT8AYwER8RIBEfER4RHxEeER0RHhEdCxEdCxESERwREhESERsREhESERoREhESERkREhESERgREhESERcREhESERYREn0AKBESERUREhESERQREhESERMRElUKAGAhwQKTgQPpjiYgwgqTgQPqjhxcvJOBA+uOEyScI4EOELyTgQPukW3ik4ED7eLi4uIC/oFOIHD4NqBwUwD4OKBwUwD4OKCBQmhw+DaggQK2cQFw+Digc6m2AFYQu/LkTFNigQCDcCCTIME0lwGqAyexAaToMAanNPgnbxABERShcLYJcvsC+CjIz4UIG/pSjQaAAAAAAAAAAAAAAAAAABY7XLmAAAAAAAAAAEDPFhr6UomAgQABQAAOzxbJgwb7AA==');

    static Errors = {
        'LobbyError.NotLobbyTable': 1801,
    }

    readonly address: c.Address
    readonly init: { code: c.Cell, data: c.Cell } | undefined

    protected constructor(address: c.Address, init?: { code: c.Cell, data: c.Cell }) {
        this.address = address;
        this.init = init;
    }

    static fromAddress(address: c.Address) {
        return new GameLobby(address);
    }

    static fromStorage(emptyStorage: {
        version: Version
        jettonMaster: c.Address
        maintainer: c.Address
        nextTableIndex: uint64
        pendingOpens: c.Dictionary<c.Address, PendingOpen>
        openOrder: c.Dictionary<uint64, c.Address>
    }, deployedOptions?: DeployedAddrOptions) {
        const initialState = {
            code: deployedOptions?.overrideContractCode ?? GameLobby.CodeCell,
            data: LobbyStorage.toCell(LobbyStorage.create(emptyStorage)),
        };
        const address = calculateDeployedAddress(initialState.code, initialState.data, deployedOptions ?? {});
        return new GameLobby(address, initialState);
    }

    static createCellOfOpenTable(body: {
        queryId: uint64
        params: TableParams
    }) {
        return OpenTable.toCell(OpenTable.create(body));
    }

    static createCellOfTableReady(body: {
        tableIndex: uint64
    }) {
        return TableReady.toCell(TableReady.create(body));
    }

    async sendDeploy(provider: ContractProvider, via: Sender, msgValue: coins, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: c.Cell.EMPTY,
            ...extraOptions
        });
    }

    async sendOpenTable(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        queryId: uint64
        params: TableParams
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: OpenTable.toCell(OpenTable.create(body)),
            ...extraOptions
        });
    }

    async sendTableReady(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        tableIndex: uint64
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: TableReady.toCell(TableReady.create(body)),
            ...extraOptions
        });
    }

    async getVersion(provider: ContractProvider): Promise<[
        bigint,
        bigint,
        bigint,
    ]> {
        const r = StackReader.fromGetMethod(3, await provider.get('get_version', []));
        return [
            r.readBigInt(),
            r.readBigInt(),
            r.readBigInt(),
        ];
    }

    async getNextTableIndex(provider: ContractProvider): Promise<bigint> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_next_table_index', []));
        return r.readBigInt();
    }

    async getTableAddress(provider: ContractProvider, index: bigint): Promise<c.Address> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_table_address', [
            { type: 'int', value: index },
        ]));
        return r.readSlice().loadAddress();
    }

    async getPendingOpens(provider: ContractProvider): Promise<c.Dictionary<c.Address, PendingOpen>> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_pending_opens', []));
        return r.readDictionary<c.Address, PendingOpen>(c.Dictionary.Keys.Address(), createDictionaryValue<PendingOpen>(PendingOpen.fromSlice, PendingOpen.store));
    }
}
