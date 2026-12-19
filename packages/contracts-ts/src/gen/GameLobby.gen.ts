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
 > struct (0x2e0e02c5) InitTable {
 > }
 */
export interface InitTable {
    readonly $: 'InitTable'
}

export const InitTable = {
    PREFIX: 0x2e0e02c5,

    create(): InitTable {
        return {
            $: 'InitTable',
        }
    },
    fromSlice(s: c.Slice): InitTable {
        loadAndCheckPrefix32(s, 0x2e0e02c5, 'InitTable');
        return {
            $: 'InitTable',
        }
    },
    store(self: InitTable, b: c.Builder): void {
        b.storeUint(0x2e0e02c5, 32);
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
    static CodeCell = c.Cell.fromBase64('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0wEx0VOEk20ocOKLAsjPhyDOghCkxpDVbQL8zwuBEss/EvpUyx/JcPsAER0RHhEdERwRHREcERsRHBEbERoRGxEaERkRGhEZERgRGREYERcRGBEXERYRFxEWERURFhEVERQRFREUEREREhERERERIBERDREfDVUaESDwBjD4J28QAREeoXC2CXL7AsjPhQgBER4B+lKJzxbJbm8AMwAAAAAAAAAAAAAAAAABqmTttgAAAAAAAAABAAqBAIL7AAA8cCGAIPSGb6UykQGbAaRREoAg9HxvpTLoMFYVusMAAfYRHREeER0RHBEdERwRGxEcERsRGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQNER8NVbARIPAGMAsRHQsREhEcERIREhEbERIREhEaERIREhEZERIREhEYERIREhEXERIREhEWERIREhEVERJzAGL7AsjPhQgBER4B+lKNBoAAAAAAAAAAAAAAAAAAapk7bYAAAAAAAAAAQM8WyYEAgvsAABwREhEUERIREhETERJVCQAZPgl+BUi+BFDMPABAYABtO2i7ft0ji0hgED0hm+ls5Ixf44TAfpIMfoAMdMf0SKiggFRgLvDAOKTW9sx4FiAQPRbMAHkMIA==');

    static Errors = {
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

    async getTableAddress(provider: ContractProvider, params: TableParams, tableIndex: bigint): Promise<c.Address> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_table_address', [
            { type: 'int', value: params.blind },
            { type: 'int', value: params.turnTime },
            { type: 'int', value: params.deckCount },
            { type: 'int', value: params.minPlayers },
            { type: 'int', value: params.maxSeats },
            { type: 'int', value: tableIndex },
        ]));
        return r.readSlice().loadAddress();
    }

    async getPendingOpens(provider: ContractProvider): Promise<c.Dictionary<c.Address, PendingOpen>> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_pending_opens', []));
        return r.readDictionary<c.Address, PendingOpen>(c.Dictionary.Keys.Address(), createDictionaryValue<PendingOpen>(PendingOpen.fromSlice, PendingOpen.store));
    }
}
