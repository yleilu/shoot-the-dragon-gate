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
 >     sendExcessesTo: address
 > }
 */
export interface InitTable {
    readonly $: 'InitTable'
    sendExcessesTo: c.Address
}

export const InitTable = {
    PREFIX: 0x2e0e02c5,

    create(args: {
        sendExcessesTo: c.Address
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
            sendExcessesTo: s.loadAddress(),
        }
    },
    store(self: InitTable, b: c.Builder): void {
        b.storeUint(0x2e0e02c5, 32);
        b.storeAddress(self.sendExcessesTo);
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
    static CodeCell = c.Cell.fromBase64('te6ccgECewEAHrEAART/APSkE/S88sgLAQIBYgIDAgLOBAUCASAPEAIBIAYHAIlGxVNSHBAZIxf5UBwg/DAOKVXwSBA+jgIMEClV8EgQPp4CPCCpVfBIED6uBQA7yUW4ED6+CUMIED7eGBDhC8k4ED7uBtgCdz4keMC7UTQ0w/TD9MP+kj6SNM/9AT0BNH4kviXKscAkls44w4GyMsPFcsPE8sP+lL6Uss/9AD0AMntVIAgJAMM7aLt+3CTIMEEjlQigED0hm+llF8E2zHhAfpI0VMFgQEL9ApvoY4qbBL6SDHTPzHTP9Mf0SSiggFRgLuUXwTbMeAFgQEL9FkwUEOAQPRbMAOkmltQA4BA9FswQxPiECPoW4AD+MO1E0NMP0w/TD/pI+kjTP/QE9ATR+JL4l1MTgQEL9ApvoY49+kjTP9M/0x8x0VBGgQEL9FkwUFSAQPRbMPgnbxBYoXC2CXL7AsjPhQgU+lKCEK1K5rXPC47LP8mBAIL7AJNfAwHiB8jLDxbLDxTLDxL6UvpSyz8S9AD0AMntVAK0hA8L1ywijkCe/Bzy9ArTP/oA0x/TB9MH0wfR+CjI+lIqzws/yVR/7VR/4lR0NlR1TlYQVhBWEFYQ8AIgbo4QMFYVggnJw4C5k4EHCJFt4t4gbuMPRxVQY0RACgsC/jAGERQGBRETBQQREgQDEREDAhEQAlD++CNR7vABU9KIbW1tbW1wIJMgwTSYAaoDVhOxAaToMFYSpzRWHVYdVh1WIVYeVh5WG1YbVhtWG1YpCsjLDxnLDxfLDxXME/pS+lIB+gLLH8sHywfLB8kHyPpUFvpUFPQAcM8LSxL0AMkVDABibLH4J28QUAyhcLYJcvsCyM+FCBL6UoIQgHMkyc8Ljss/GcsPyYEAgvsAFxBGEDVBQwL+Acj0AI0EAAAAAEAAAAAAAAAAAAAAABDPFhPLD8vPyQLIzMzMyQHIz4TQzMz5FsjPigBAy//PUALI+lIfyz8uzws/AREQAcsfVCDzgQEL9EEOyPpSQMyAQPRDCqT4J28QAREVoXC2CXL7AohtbW1tbXAgkyDBNJcBqgMusQGk6BUNAf4wLac0ERjIyw8BERcByw8BERUByw8BERcBzAEREgH6UgEREAH6UlAL+gIZyx8XywcVywcBEREBywfJBsj6VBr6VBr0AHDPC0sd9ADJCcj0AI0EAAAAAEAAAAAAAAAAAAAAABDPFhvLDxnLz8kByMwXzBbMycjPiYgBUxfIz4TQDgA+zMz5Fs8L/4EAjM8LdBfMFszPkLg4CxYV+lLJgwb7AAIBWBESADu+C59qJoaYeY6YeY6YeY/SQY/SQY6Z/6Ahj6AhjowCASATFAP5tKGdqJoaYfph+mH/SR9JGmfmPoCGPoCGOj8FGR9KQtln+TENra2tra4EEmQYJpMANUBqwhYgNJ0GBfTmgZkZYeN5YeM5YeLZgt9KQz9KSgG/QEN5Y+M5YOL5YOK5YPkhGR9Kgn9Kgp6ADhnhaWKegBkgOR6AETniwllh4lAVFhcAN7BkO1E0NMP0w/TD/pIMfpIMdM/MfQEMfQEMdGAAO7JW+1E0NMPMdMPMdMPMfpIMfpIMdM/MfQE9AQx0YAEU/wD0pBP0vPLICxgAIQAAAAEAAAAAAAAAAAAAAABAADjLz8kDyMzMEszJAcjPhNDMzPkWyM+KAEDL/89QAgFiGRoCAs0bHAIBICwtAgEgQEECASAdHgIBIB8gAgEgIiMAYztou37bKEhgCD0hm+lkI4dAfpI0gAx0gAx0wEx0SLHBZRsIdsx4CKAIPR8b6XoXwRtgAfccC2AIPSGb6UykQGbAaRRHoAg9HxvpTLoMHAugCD0hm+lkI4ZAfpIMdIA0gAx0wEx0ZMBpAHeL4Ag9HxvpehbIaIiqCOgAqi5kTDhU7uAIPSGb6WQjiUB+kjSADHSANMB0SMDyPpSz4ESygDLAUAfgCD0Q1HRgCD0fG+lgIQA06F8DiwLIz4cgzoIQiyhRIs8LgQH6Aslw+wAD9SPeHAtgCD0hm+lMpEBmwGkUR6AIPR8b6Uy6DBWF7mOFTBsMzMzFhUUbUAUbVBCbW1acALbMeBRrIAg9HxvpWwSnjArgCD0hm+lbBKSMG3f31RwDIAg9A7yifpI0gDSANMB0SNWGIEBC/QKb6GT+gDRkjBw4lYfueMPCoCQlJgDrG1tbW1tcCCTIME0lwGqAymxAaToMCinNBERyMsPAREQAcsPHssPHMwa+lIY+lJQBvoCFMsfEssHywfLB8kByPpUEvpUEvQAcM8LSxL0AMkCyPQAjQQAAAAAQAAAAAAAAAAAAAAAEM8WFMsPEsvPyQLIzMzMyYACiAY4iW1AugCD0WzCLAsjPhyDOghAyqtPvzwuBHvpSz4WAyXD7AI4pIsj6UhLKAM+DywFAP4Ag9EOLAsjPhyDOghAhA+OszwuBEvpSyXD7AAziAv4xODg4ODgk4wElyPpSFcoAz4ETywFUIGuAIPRDKaoAVhWnNLmOGDE4cCCTIME0mAGqA1YUsQGk6DBWE6c0Cd5UaSQp2jIhqgGuE6EKpVRgtCraMiGqAa4coQOlCKSLAsjPhyDOghBenqqRzwuBIc8LP1Jg+lIjzwsHIs8LB8lwJygACOMaVQoB/jQkVhGBAQv0Cm+hk/oA0ZIwcOJWGKEgncgB+gJSUhESgQEL9EGbMFJAERGBAQv0WTDiD1YXoH8lVhGBAQv0Cm+hk/oA0ZIwcOKLAsjPk3eLdVJSgPpSWPoCz4TAycjPhyASznHPC2HMyXD7AIsCyM+HIM6CCHzkOc8LgSL6AskpAfz7ACKADakIIoANqQihIMABkjB/lMD/wwDijks1OPgjVhaggQCCU3SAIPQO8on6SNIAMdIAMdMBMdFTYosCyM+HIM6CEKTGkNXPC4ESyz8S+lTLH8lw+wAQShBJEGgQVxBWQFUD2zHhN1ttbW1tcG1tiwLIz5CeMmyCLc8LPxsqABxw+wAREBERERABERABBAH8+lLPhEAibpRsEs+Blc+DEssH4iFukzHPgZTPg8sA4s+EAsnIz4cgGc5xzwthGMzJJ/sAEFoQmxB4EDZFE0C7BFYRVhrwBSKOFlNqgCD0DvKJ+kjSADHSADHTATHRU4STbShw4osCyM+HIM6CEKTGkNXPC4ESyz8S+lTLH8lwKwAU+wAQrBCbEJpVFwIBWC4vAgEgNjcCASAwMQCvt/P9qIQaGoY6hjrpmh6Ahjpj5jpj5jpn5jpgADOaY+Y6YOY6YOY6Y+Y72mH6eeY6IDoa6ZoaYeY6YeY6YeY6hj9JBj9JBj9ABjpj5jpg+mDmOmDmOjTmkAIBIDIzAEWx0btRNDUMddM0PpQMfpQMfQE+gAx+gAx+gAx0z8x9AQx0YABNrMh2omhrpmhph+mH6YfqGP0kGP0kGP0AGOmPmOmDmOmDmOmDmOjAAgFYNDUAXaST2omhqGOoY66ZoegJpj5jpj5jpn5jpgADOaY+Y6YOY6YOY6Y+Y72mHmOnnmOjAD+lc9qJoahjrpmh9KBj9KBj6Ahj9AH0AfQBpn5j6AhjowIBZjg5AgFYOjsAPa67dqJoa6ZoaYfph+mH6n0kfSR9AGmP6YPpg+mD6MAAya+/dqJoahjqGOumaHoCaY+Y6Y/pn+mAAM3pj+mD6YPpj8CAQUw2gLa2tqwBuHEA6YeY6eeY6McLqRvAEHoHeUT9JGkAGOkAGOmAmOjAgEROL4IZNra2traDAgG4cQgriCMKqoHAAgEgPD0CASA+PwBFrd12omhqGOumaH0oGP0oGPoCGP0AGP0AGP0AGOmfmPoCaMAARa9gdqJoahjrpmh9KH0oGPoCGP0AGP0AGP0AGOmfmPoCGOjAAKmu/HaiaGoY6hjrpmh6AmmPmOmPmOmf6YAAzumP6YOY6YOY6Y/AgEFKNrasOHEA6YeY6eeY6McJgcAQegd5RP0kaQAY6QAY6YCY6MuIEa+Btrgs8SxAAGOuk/aiaGoY66ZofSgY/SgY+gJ9ABj9ABj9ABjpn5j6AhjowICF+gU30Mn9AGjJGDhxQAIBIEJDAgEgeXoD9T4keMC7UTQ1NTXTALQ0w/TD9MP1PpI+kj6ANMf0wfTB9MH0QvQ+lD6UPQE+gD6APoA0z/0BNERE9D0BNMf0x/TP9MAAZvTH9MH0wfTH4EAgphtAW1tbVgDcOIB0w/Tz9Ft+JL4l5LwAgCS8AcAVhjBAZZWGMIPwwDjDYERFRgBRO2i7fsycJMgwTOOFyCqAVIgrYAPsFMwuZUTXwPbMeAToQKk6F8DgDOAC/u1E0NTU10wC0NMP0w/TD9T6SPpI+gDTH9MH0wfTB9EL0PpQ+lD0BPoA+gD6ANM/9ATRERPQ9ATTH9Mf0z/TAAGb0x/TB9MH0x+BAIKYbQFtbW1YA3DiAdMP08/R+JKS8AcAVhXBAZF/llYVwg/DAOKTgQPo4w4gbpLy8OEw+CpHSAACfwH+k4ED6I43VhfBApOBA+mOLFYhwgqTgQPqjiFWF1YivJOBA+uOFVYanVYZgQ4QvJOBA+6RbeKTgQPt4uLi4uIgbpLy8OEw+CpWIQFWIQFWIQFWIQFWIQFWIQFWIQFWIQFWIQFWIQFWLFAM2rEByM+E0MzM+RbIz4oAQMv/z1D4KE0AblYUwQKTgQPpjixWHsIKk4ED6o4hVhRWH7yTgQPrjhVWF51WFoEOELyTgQPukW3ik4ED7eLi4uIC/FYeAVYeAVYeAVYeAVYeAVYeAVYeAVYeAVYeAVYeAVYpUAzasQHIz4TQzMz5FsjPigBAy//PUPgoxwXy4+xWEiBuklt/lccFs8MA4pJXHo6TghAPin6lVh/XSYMGuZMwVx7jDuIRGsjLDwERGQHLDwERFwHLDwERFQHMARETAUlKAvwRH9MfMdMfESC9jvARHtcLPyBWHoBA9A5voY5J+kj6ANMfMdFSIBEggED0WzAhVhKBAQv0Cm+hk/oA0ZIwcOJWIKAgncgB+gJSIhETgQEL9EGbMFIQERKBAQv0WTDiDlYfoYEAhZkwbW0RHxERDnDik1cfW+MNDhEcDhC+4w1LTADI+lIBEREB+lJQD/oCHcsfG8sHGcsHARESAcsHyQbI+lQV+lQT9AAB+gIB+gIB+gIcyz8c9ADJC8j0AMsfyx/LPwWeBM+DFMsfE8sHEssHyx+UXwTPgeLLDxPLz8kCyMzMzMntVADUiwLIz5NO/Yr2UjD6UgERIfoCE8s/ycjPhyABESABznHPC2EBER8BzMlw+wBWHS2BAQv0Cm+hk/oA0ZIwcOKLAsjPk3eLdVIBESAB+lIB+gLPhkDJyM+HIAERHwHOcc8LYQERHgHMyXD7AAAEVx4D/McF8uPsViLHAJRfBFce4w4RGsjLDwERGQHLDwERFwHLDwERFQHMARETAfpSARERAfpSUA/6Ah3LHxvLBxnLBwEREgHLB8kGyPpUFfpUE/QAAfoCAfoCAfoCHMs/HPQAyQvI9ADLH8sfyz8FlF8Ez4HjDcsPE8vPyQLIzMzMyU5PUAHmViLXLCFwcBYsjmYQJF8EVxFWEW7y5kJWEIIImJaAvvLkTBEe1ywhcHAWLPK/+kjR+CdvEAEREaFwtgly+wL4KMjPhQhWGAH6Uo0GgAAAAAAAAAAAAAAAAAAWO1y5gAAAAAAAAABAzxb6Us+ByYMG+wDjDlEAHATPgxTLHxPLBxLLB8sfAATtVAMo1ywkQpu/TI8J1ywi041+pOMP4w1SU1QD6jBXIlR9y1R9y1R9y1R9yvAEIG7y1LEhgguThwC+8uRMJsMAlVOgusMAkXDiIOMAD4Ag9FswiwLIz4cgzoIQMqrT788LgVIw+lLPhIDJcPsADpMyVyDjDfgnbxCicLYJcvsCyM+FCAERHwH6UonPFsmBAIL7AFVWdAO41ywljC6d1I8J1ywjchPY1OMP4w0RHBEdERwJERwJERERGxERERERGhERERERGRERERERGBERERERFxERERERFhERERERFRERERERFBERERERExEREREREhERVQhYWVoB/jBXIlR9y1R9y1R9y1R9yvAEbvLksHAugCD0hm+lMpEBmwGkUR+AIPR8b6Uy6DBWILny5LIhVhOBAQv0Cm+hk/oA0ZIwcOJWGb7y5LMggguThwC+8uRMIcj6Us+EIFQg34Ag9EMspIsCyM+HIM6CEETzh7bPC4FSMPpSHssfyXB2AKg3Nzc3N21tbW1wbW2LAsjPkJ4ybIJWEM8LP1Lg+lLPh8AjbpQzAs+Blc+DE8sH4iFukzHPgZTPg8sA4s+EAsnIz4cgEs5xzwthzMkh+wAQSxA6SYcB+BCtEJwQixB9EGwQWxBNEDxL3FYRVhnwBSKOFlNqgCD0DvKJ+kjSADHSADHTATHRU4STbShw4osCyM+HIM6CEKTGkNXPC4ESyz8S+lTLH8lw+wARHhEfER4RHREeER0RHBEdERwRGxEcERsRGhEbERoRGREaERkRGBEZERhXAOwRFxEYERcRFhEXERYRFREWERUNESANEKwQmxCKEHkQaBBXEEYQNUAUESET8AYwER4RHxEeCxEeCxETER0RExETERwRExETERsRExETERoRExETERkRExETERgRExETERcRExETERYRExETERURExETERQRE1UKAf4wODhXIAPy5RRTaoAg9A7yifpI0gDSANMBMdEiViLHBfLlFfgjUAe58uUWJ4ILk4cAvvLkTCHI+lLKABXKAM+EgEB7gCD0Q21tbW1wbW2LAsjPkJ4ybIIvzws/G/pSz4bAIm6UbBLPgZXPgxLLB+IhbpMxz4GUz4PLAOLPhALJWwPM1ywid+JgdI9bMTMC1ywiZUHuROMPDhEdDg0RHA0RGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURFBEVERQRExEUERMREhETERIRERESERECERACHxCtCwxVgOMNXV5fAf4wBvLlFFOdgCD0DvKJ+kjSANIA0wEx0VMkxwXy5RX4I1AKufLlFhEj1ywljC6d1PK/+gDTAAGS0wCSbQHi0SFWHL7y5XghVhW78uV5IlYWgQEL9ApvoZP6ANGSMHDiLIANqQgsgA2pCLpzcuMEI6i+8uV6K4ANqQgrgA2pCLogbQH6yM+HIBnOcc8LYRjMySf7ABBKEJwQixBHEDZFE0BMHVYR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ygAbygDPhIACEREdgCD0Q21tbW1wERAZbeMEERi2C4sCyM+QnjJsglYSzws/F/pSHcsCLW5yAfyUPQzPgZXPgx3LB+JWF26WVxcRFs+BmM+DAREXAcsA4gEREfoCUAn6AsnIz4cgEs5xzwthzMkq+wAQahCcEIsQZxBtBRESBRBNECNMvVYhVhnwBSKOFlNqgCD0DvKJ+kjSADHSADHTATHRU4STbShw4osCyM+HIM6CEKTGkNVzAvzPC4ESyz8S+lTLH8lw+wARHhEfER4RHREeER0RHBEdERwRGxEcERsRGhEbERoRGREaERkRGBEZERgRFxEYERcRFhEXERYRFREWERURERESEREREREhERENESANVRoRIfAGMPgnbxABER+hcLYJcvsCyM+FCAERHwH6UonPFsl0dQAzAAAAAAAAAAAAAAAAAAGqZO22AAAAAAAAAAEACoEAgvsAAdD7ACWRcI4ecCGAIPSGb6UykQGbAaRREoAg9HxvpTLoMFYWusMA4pMyVyDjDfgnbxBQDKFwtgly+wLIz4UIAREfAfpSjQaAAAAAAAAAAAAAAAAAAGqZO22AAAAAAAAAAEDPFsmBAIL7AHcB9hEeER8RHhEdER4RHREcER0RHBEbERwRGxEaERsRGhEZERoRGREYERkRGBEXERgRFxEWERcRFhEVERYRFQ0RIA1VsBEh8AYwCxEeCxETER0RExETERwRExETERsRExETERoRExETERkRExETERgRExETERcRExETERYRE3gAHBETERURExETERQRE1UJABk+CX4FSL4EUMw8AEBgAG07aLt+3SOLSGAQPSGb6WzkjF/jhMB+kgx+gAx0x/RIqKCAVGAu8MA4pNb2zHgWIBA9FswAeQwg');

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
