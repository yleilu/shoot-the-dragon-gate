// AUTO-GENERATED, do not edit
// It's a TypeScript wrapper for a TestGameTable contract in Tolk.
/* eslint-disable */

import * as c from '@ton/core';
import { beginCell, ContractProvider, Sender, SendMode } from '@ton/core';

// ————————————————————————————————————————————
//   predefined types and functions
//

type RemainingBitsAndRefs = c.Slice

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

function formatPrefix(prefixNum: number, prefixLen: number): string {
    return prefixLen % 4 ? `0b${prefixNum.toString(2).padStart(prefixLen, '0')}` : `0x${prefixNum.toString(16).padStart(prefixLen / 4, '0')}`;
}

function loadAndCheckPrefix(s: c.Slice, expected: number, prefixLen: number, structName: string): void {
    let prefix = s.loadUint(prefixLen);
    if (prefix !== expected) {
        throw new Error(`Incorrect prefix for '${structName}': expected ${formatPrefix(expected, prefixLen)}, got ${formatPrefix(prefix, prefixLen)}`);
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

function storeTolkBitsN(v: c.Slice, nBits: number, b: c.Builder): void {
    if (v.remainingBits !== nBits) { throw new Error(`expected ${nBits} bits, got ${v.remainingBits}`); }
    if (v.remainingRefs !== 0) { throw new Error(`expected 0 refs, got ${v.remainingRefs}`); }
    b.storeSlice(v);
}

function loadTolkBitsN(s: c.Slice, nBits: number): c.Slice {
    return new c.Slice(new c.BitReader(s.loadBits(nBits)), []);
}

function storeTolkRemaining(v: RemainingBitsAndRefs, b: c.Builder): void {
    b.storeSlice(v);
}

function loadTolkRemaining(s: c.Slice): RemainingBitsAndRefs {
    let rest = s.clone();
    s.loadBits(s.remainingBits);
    while (s.remainingRefs) {
        s.loadRef();
    }
    return rest;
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

    readNullable<T>(readFn_T: (r: StackReader) => T): T | null {
        if (this.tuple[0].type === 'null') {
            this.tuple.shift();
            return null;
        }
        return readFn_T(this);
    }

    readWideNullable<T>(stackW: number, readFn_T: (r: StackReader) => T): T | null {
        const slotTypeId = this.tuple[stackW - 1];
        if (slotTypeId?.type !== 'int') {
            throw new Error(`not 'int' on a stack`);
        }
        if (slotTypeId.value === 0n) {
            this.tuple = this.tuple.slice(stackW);
            return null;
        }
        const valueT = readFn_T(this);
        this.tuple.shift();
        return valueT;
    }

    readCellRef<T>(loadFn_T: LoadCallback<T>): CellRef<T> {
        return { ref: loadFn_T(this.readCell().beginParse()) };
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

type uint2 = bigint
type uint8 = bigint
type uint16 = bigint
type uint32 = bigint
type uint64 = bigint
type uint208 = bigint

type bits192 = c.Slice

/**
 > struct LedgerView {
 >     pot: coins
 >     acceptedTotal: coins
 >     withdrawnTotal: coins
 > }
 */
export interface LedgerView {
    readonly $: 'LedgerView'
    pot: coins
    acceptedTotal: coins
    withdrawnTotal: coins
}

export const LedgerView = {
    create(args: {
        pot: coins
        acceptedTotal: coins
        withdrawnTotal: coins
    }): LedgerView {
        return {
            $: 'LedgerView',
            ...args
        }
    },
    fromSlice(s: c.Slice): LedgerView {
        return {
            $: 'LedgerView',
            pot: s.loadCoins(),
            acceptedTotal: s.loadCoins(),
            withdrawnTotal: s.loadCoins(),
        }
    },
    store(self: LedgerView, b: c.Builder): void {
        b.storeCoins(self.pot);
        b.storeCoins(self.acceptedTotal);
        b.storeCoins(self.withdrawnTotal);
    },
    toCell(self: LedgerView): c.Cell {
        return makeCellFrom<LedgerView>(self, LedgerView.store);
    }
}

/**
 > struct TurnView {
 >     seatKey: uint32
 >     player: address
 >     gate1: uint8
 >     gate2: uint8
 >     deadline: uint32
 > }
 */
export interface TurnView {
    readonly $: 'TurnView'
    seatKey: uint32
    player: c.Address
    gate1: uint8
    gate2: uint8
    deadline: uint32
}

export const TurnView = {
    create(args: {
        seatKey: uint32
        player: c.Address
        gate1: uint8
        gate2: uint8
        deadline: uint32
    }): TurnView {
        return {
            $: 'TurnView',
            ...args
        }
    },
    fromSlice(s: c.Slice): TurnView {
        return {
            $: 'TurnView',
            seatKey: s.loadUintBig(32),
            player: s.loadAddress(),
            gate1: s.loadUintBig(8),
            gate2: s.loadUintBig(8),
            deadline: s.loadUintBig(32),
        }
    },
    store(self: TurnView, b: c.Builder): void {
        b.storeUint(self.seatKey, 32);
        b.storeAddress(self.player);
        b.storeUint(self.gate1, 8);
        b.storeUint(self.gate2, 8);
        b.storeUint(self.deadline, 32);
    },
    toCell(self: TurnView): c.Cell {
        return makeCellFrom<TurnView>(self, TurnView.store);
    }
}

/**
 > struct RoundView {
 >     roundId: uint64
 >     turn: TurnView?
 >     cursor: uint32
 > }
 */
export interface RoundView {
    readonly $: 'RoundView'
    roundId: uint64
    turn: TurnView | null
    cursor: uint32
}

export const RoundView = {
    create(args: {
        roundId: uint64
        turn: TurnView | null
        cursor: uint32
    }): RoundView {
        return {
            $: 'RoundView',
            ...args
        }
    },
    fromSlice(s: c.Slice): RoundView {
        return {
            $: 'RoundView',
            roundId: s.loadUintBig(64),
            turn: s.loadBoolean() ? TurnView.fromSlice(s) : null,
            cursor: s.loadUintBig(32),
        }
    },
    store(self: RoundView, b: c.Builder): void {
        b.storeUint(self.roundId, 64);
        storeTolkNullable<TurnView>(self.turn, b, TurnView.store);
        b.storeUint(self.cursor, 32);
    },
    toCell(self: RoundView): c.Cell {
        return makeCellFrom<RoundView>(self, RoundView.store);
    }
}

/**
 > struct ShoeView {
 >     cardsLeft: uint16
 >     fullSize: uint16
 > }
 */
export interface ShoeView {
    readonly $: 'ShoeView'
    cardsLeft: uint16
    fullSize: uint16
}

export const ShoeView = {
    create(args: {
        cardsLeft: uint16
        fullSize: uint16
    }): ShoeView {
        return {
            $: 'ShoeView',
            ...args
        }
    },
    fromSlice(s: c.Slice): ShoeView {
        return {
            $: 'ShoeView',
            cardsLeft: s.loadUintBig(16),
            fullSize: s.loadUintBig(16),
        }
    },
    store(self: ShoeView, b: c.Builder): void {
        b.storeUint(self.cardsLeft, 16);
        b.storeUint(self.fullSize, 16);
    },
    toCell(self: ShoeView): c.Cell {
        return makeCellFrom<ShoeView>(self, ShoeView.store);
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
 > struct (0x885377e9) Join {
 > }
 */
export interface Join {
    readonly $: 'Join'
}

export const Join = {
    PREFIX: 0x885377e9,

    create(): Join {
        return {
            $: 'Join',
        }
    },
    fromSlice(s: c.Slice): Join {
        loadAndCheckPrefix32(s, 0x885377e9, 'Join');
        return {
            $: 'Join',
        }
    },
    store(self: Join, b: c.Builder): void {
        b.storeUint(0x885377e9, 32);
    },
    toCell(self: Join): c.Cell {
        return makeCellFrom<Join>(self, Join.store);
    }
}

/**
 > struct (0x5a71afd4) Leave {
 > }
 */
export interface Leave {
    readonly $: 'Leave'
}

export const Leave = {
    PREFIX: 0x5a71afd4,

    create(): Leave {
        return {
            $: 'Leave',
        }
    },
    fromSlice(s: c.Slice): Leave {
        loadAndCheckPrefix32(s, 0x5a71afd4, 'Leave');
        return {
            $: 'Leave',
        }
    },
    store(self: Leave, b: c.Builder): void {
        b.storeUint(0x5a71afd4, 32);
    },
    toCell(self: Leave): c.Cell {
        return makeCellFrom<Leave>(self, Leave.store);
    }
}

/**
 > struct (0xb185d3ba) Shoot {
 >     bet: coins
 >     choice: Choice?
 > }
 */
export interface Shoot {
    readonly $: 'Shoot'
    bet: coins
    choice: Choice | null
}

export const Shoot = {
    PREFIX: 0xb185d3ba,

    create(args: {
        bet: coins
        choice: Choice | null
    }): Shoot {
        return {
            $: 'Shoot',
            ...args
        }
    },
    fromSlice(s: c.Slice): Shoot {
        loadAndCheckPrefix32(s, 0xb185d3ba, 'Shoot');
        return {
            $: 'Shoot',
            bet: s.loadCoins(),
            choice: s.loadBoolean() ? Choice.fromSlice(s) : null,
        }
    },
    store(self: Shoot, b: c.Builder): void {
        b.storeUint(0xb185d3ba, 32);
        b.storeCoins(self.bet);
        storeTolkNullable<Choice>(self.choice, b, Choice.store);
    },
    toCell(self: Shoot): c.Cell {
        return makeCellFrom<Shoot>(self, Shoot.store);
    }
}

/**
 > struct (0x6e427b1a) Pass {
 > }
 */
export interface Pass {
    readonly $: 'Pass'
}

export const Pass = {
    PREFIX: 0x6e427b1a,

    create(): Pass {
        return {
            $: 'Pass',
        }
    },
    fromSlice(s: c.Slice): Pass {
        loadAndCheckPrefix32(s, 0x6e427b1a, 'Pass');
        return {
            $: 'Pass',
        }
    },
    store(self: Pass, b: c.Builder): void {
        b.storeUint(0x6e427b1a, 32);
    },
    toCell(self: Pass): c.Cell {
        return makeCellFrom<Pass>(self, Pass.store);
    }
}

/**
 > struct (0x4efc4c0e) Timeout {
 >     roundId: uint64
 > }
 */
export interface Timeout {
    readonly $: 'Timeout'
    roundId: uint64
}

export const Timeout = {
    PREFIX: 0x4efc4c0e,

    create(args: {
        roundId: uint64
    }): Timeout {
        return {
            $: 'Timeout',
            ...args
        }
    },
    fromSlice(s: c.Slice): Timeout {
        loadAndCheckPrefix32(s, 0x4efc4c0e, 'Timeout');
        return {
            $: 'Timeout',
            roundId: s.loadUintBig(64),
        }
    },
    store(self: Timeout, b: c.Builder): void {
        b.storeUint(0x4efc4c0e, 32);
        b.storeUint(self.roundId, 64);
    },
    toCell(self: Timeout): c.Cell {
        return makeCellFrom<Timeout>(self, Timeout.store);
    }
}

/**
 > struct (0x4ca83dc8) Withdraw {
 >     amount: coins
 > }
 */
export interface Withdraw {
    readonly $: 'Withdraw'
    amount: coins
}

export const Withdraw = {
    PREFIX: 0x4ca83dc8,

    create(args: {
        amount: coins
    }): Withdraw {
        return {
            $: 'Withdraw',
            ...args
        }
    },
    fromSlice(s: c.Slice): Withdraw {
        loadAndCheckPrefix32(s, 0x4ca83dc8, 'Withdraw');
        return {
            $: 'Withdraw',
            amount: s.loadCoins(),
        }
    },
    store(self: Withdraw, b: c.Builder): void {
        b.storeUint(0x4ca83dc8, 32);
        b.storeCoins(self.amount);
    },
    toCell(self: Withdraw): c.Cell {
        return makeCellFrom<Withdraw>(self, Withdraw.store);
    }
}

/**
 > struct (0xa4c690d5) UpkeepState {
 >     roundId: uint64
 >     playerOnTurn: address?
 >     turnDeadline: uint32
 > }
 */
export interface UpkeepState {
    readonly $: 'UpkeepState'
    roundId: uint64
    playerOnTurn: c.Address | null
    turnDeadline: uint32
}

export const UpkeepState = {
    PREFIX: 0xa4c690d5,

    create(args: {
        roundId: uint64
        playerOnTurn: c.Address | null
        turnDeadline: uint32
    }): UpkeepState {
        return {
            $: 'UpkeepState',
            ...args
        }
    },
    fromSlice(s: c.Slice): UpkeepState {
        loadAndCheckPrefix32(s, 0xa4c690d5, 'UpkeepState');
        return {
            $: 'UpkeepState',
            roundId: s.loadUintBig(64),
            playerOnTurn: s.loadMaybeAddress(),
            turnDeadline: s.loadUintBig(32),
        }
    },
    store(self: UpkeepState, b: c.Builder): void {
        b.storeUint(0xa4c690d5, 32);
        b.storeUint(self.roundId, 64);
        b.storeAddress(self.playerOnTurn);
        b.storeUint(self.turnDeadline, 32);
    },
    toCell(self: UpkeepState): c.Cell {
        return makeCellFrom<UpkeepState>(self, UpkeepState.store);
    }
}

/**
 > struct (0x44f387b6) SeatAdded {
 >     player: address
 >     seatKey: uint32
 > }
 */
export interface SeatAdded {
    readonly $: 'SeatAdded'
    player: c.Address
    seatKey: uint32
}

export const SeatAdded = {
    PREFIX: 0x44f387b6,

    create(args: {
        player: c.Address
        seatKey: uint32
    }): SeatAdded {
        return {
            $: 'SeatAdded',
            ...args
        }
    },
    fromSlice(s: c.Slice): SeatAdded {
        loadAndCheckPrefix32(s, 0x44f387b6, 'SeatAdded');
        return {
            $: 'SeatAdded',
            player: s.loadAddress(),
            seatKey: s.loadUintBig(32),
        }
    },
    store(self: SeatAdded, b: c.Builder): void {
        b.storeUint(0x44f387b6, 32);
        b.storeAddress(self.player);
        b.storeUint(self.seatKey, 32);
    },
    toCell(self: SeatAdded): c.Cell {
        return makeCellFrom<SeatAdded>(self, SeatAdded.store);
    }
}

/**
 > enum SeatRemovedReason { 3 variants }
 */
export type SeatRemovedReason = bigint

export const SeatRemovedReason = {
    Leave: 0n,
    ShortTurn: 1n,
    Timeout: 2n,

    fromSlice(s: c.Slice): SeatRemovedReason {
        return s.loadUintBig(2);
    },
    store(self: SeatRemovedReason, b: c.Builder): void {
        b.storeUint(self, 2);
    },
    toCell(self: SeatRemovedReason): c.Cell {
        return makeCellFrom<SeatRemovedReason>(self, SeatRemovedReason.store);
    }
}

/**
 > struct (0x32aad3ef) SeatRemoved {
 >     player: address
 >     reason: SeatRemovedReason
 > }
 */
export interface SeatRemoved {
    readonly $: 'SeatRemoved'
    player: c.Address
    reason: SeatRemovedReason
}

export const SeatRemoved = {
    PREFIX: 0x32aad3ef,

    create(args: {
        player: c.Address
        reason: SeatRemovedReason
    }): SeatRemoved {
        return {
            $: 'SeatRemoved',
            ...args
        }
    },
    fromSlice(s: c.Slice): SeatRemoved {
        loadAndCheckPrefix32(s, 0x32aad3ef, 'SeatRemoved');
        return {
            $: 'SeatRemoved',
            player: s.loadAddress(),
            reason: SeatRemovedReason.fromSlice(s),
        }
    },
    store(self: SeatRemoved, b: c.Builder): void {
        b.storeUint(0x32aad3ef, 32);
        b.storeAddress(self.player);
        SeatRemovedReason.store(self.reason, b);
    },
    toCell(self: SeatRemoved): c.Cell {
        return makeCellFrom<SeatRemoved>(self, SeatRemoved.store);
    }
}

/**
 > struct (0x2103e3ac) TurnSkipped {
 >     player: address
 > }
 */
export interface TurnSkipped {
    readonly $: 'TurnSkipped'
    player: c.Address
}

export const TurnSkipped = {
    PREFIX: 0x2103e3ac,

    create(args: {
        player: c.Address
    }): TurnSkipped {
        return {
            $: 'TurnSkipped',
            ...args
        }
    },
    fromSlice(s: c.Slice): TurnSkipped {
        loadAndCheckPrefix32(s, 0x2103e3ac, 'TurnSkipped');
        return {
            $: 'TurnSkipped',
            player: s.loadAddress(),
        }
    },
    store(self: TurnSkipped, b: c.Builder): void {
        b.storeUint(0x2103e3ac, 32);
        b.storeAddress(self.player);
    },
    toCell(self: TurnSkipped): c.Cell {
        return makeCellFrom<TurnSkipped>(self, TurnSkipped.store);
    }
}

/**
 > struct (0x5e9eaa91) RoundStarted {
 >     roundId: uint64
 >     player: address
 >     gate1: uint8
 >     gate2: uint8
 > }
 */
export interface RoundStarted {
    readonly $: 'RoundStarted'
    roundId: uint64
    player: c.Address
    gate1: uint8
    gate2: uint8
}

export const RoundStarted = {
    PREFIX: 0x5e9eaa91,

    create(args: {
        roundId: uint64
        player: c.Address
        gate1: uint8
        gate2: uint8
    }): RoundStarted {
        return {
            $: 'RoundStarted',
            ...args
        }
    },
    fromSlice(s: c.Slice): RoundStarted {
        loadAndCheckPrefix32(s, 0x5e9eaa91, 'RoundStarted');
        return {
            $: 'RoundStarted',
            roundId: s.loadUintBig(64),
            player: s.loadAddress(),
            gate1: s.loadUintBig(8),
            gate2: s.loadUintBig(8),
        }
    },
    store(self: RoundStarted, b: c.Builder): void {
        b.storeUint(0x5e9eaa91, 32);
        b.storeUint(self.roundId, 64);
        b.storeAddress(self.player);
        b.storeUint(self.gate1, 8);
        b.storeUint(self.gate2, 8);
    },
    toCell(self: RoundStarted): c.Cell {
        return makeCellFrom<RoundStarted>(self, RoundStarted.store);
    }
}

/**
 > enum BalanceChangedReason { 5 variants }
 */
export type BalanceChangedReason = bigint

export const BalanceChangedReason = {
    Deposit: 0n,
    Blind: 1n,
    Result: 2n,
    Withdraw: 3n,
    WithdrawReturned: 4n,

    fromSlice(s: c.Slice): BalanceChangedReason {
        return s.loadUintBig(3);
    },
    store(self: BalanceChangedReason, b: c.Builder): void {
        b.storeUint(self, 3);
    },
    toCell(self: BalanceChangedReason): c.Cell {
        return makeCellFrom<BalanceChangedReason>(self, BalanceChangedReason.store);
    }
}

/**
 > struct (0xdde2dd54) BalanceChanged {
 >     player: address
 >     balance: coins
 >     reason: BalanceChangedReason
 > }
 */
export interface BalanceChanged {
    readonly $: 'BalanceChanged'
    player: c.Address
    balance: coins
    reason: BalanceChangedReason
}

export const BalanceChanged = {
    PREFIX: 0xdde2dd54,

    create(args: {
        player: c.Address
        balance: coins
        reason: BalanceChangedReason
    }): BalanceChanged {
        return {
            $: 'BalanceChanged',
            ...args
        }
    },
    fromSlice(s: c.Slice): BalanceChanged {
        loadAndCheckPrefix32(s, 0xdde2dd54, 'BalanceChanged');
        return {
            $: 'BalanceChanged',
            player: s.loadAddress(),
            balance: s.loadCoins(),
            reason: BalanceChangedReason.fromSlice(s),
        }
    },
    store(self: BalanceChanged, b: c.Builder): void {
        b.storeUint(0xdde2dd54, 32);
        b.storeAddress(self.player);
        b.storeCoins(self.balance);
        BalanceChangedReason.store(self.reason, b);
    },
    toCell(self: BalanceChanged): c.Cell {
        return makeCellFrom<BalanceChanged>(self, BalanceChanged.store);
    }
}

/**
 > struct (0x007ce439) PotChanged {
 >     pot: coins
 > }
 */
export interface PotChanged {
    readonly $: 'PotChanged'
    pot: coins
}

export const PotChanged = {
    PREFIX: 0x007ce439,

    create(args: {
        pot: coins
    }): PotChanged {
        return {
            $: 'PotChanged',
            ...args
        }
    },
    fromSlice(s: c.Slice): PotChanged {
        loadAndCheckPrefix32(s, 0x007ce439, 'PotChanged');
        return {
            $: 'PotChanged',
            pot: s.loadCoins(),
        }
    },
    store(self: PotChanged, b: c.Builder): void {
        b.storeUint(0x007ce439, 32);
        b.storeCoins(self.pot);
    },
    toCell(self: PotChanged): c.Cell {
        return makeCellFrom<PotChanged>(self, PotChanged.store);
    }
}

/**
 > struct (0x8b285122) PotEnded {
 >     pot: coins
 > }
 */
export interface PotEnded {
    readonly $: 'PotEnded'
    pot: coins
}

export const PotEnded = {
    PREFIX: 0x8b285122,

    create(args: {
        pot: coins
    }): PotEnded {
        return {
            $: 'PotEnded',
            ...args
        }
    },
    fromSlice(s: c.Slice): PotEnded {
        loadAndCheckPrefix32(s, 0x8b285122, 'PotEnded');
        return {
            $: 'PotEnded',
            pot: s.loadCoins(),
        }
    },
    store(self: PotEnded, b: c.Builder): void {
        b.storeUint(0x8b285122, 32);
        b.storeCoins(self.pot);
    },
    toCell(self: PotEnded): c.Cell {
        return makeCellFrom<PotEnded>(self, PotEnded.store);
    }
}

/**
 > struct (0x278c9b20) RoundEnded {
 >     roundId: uint64
 >     player: address
 >     outcome: Outcome
 >     hitCard: uint8?
 >     choice: Choice?
 >     bet: coins
 >     amount: coins
 > }
 */
export interface RoundEnded {
    readonly $: 'RoundEnded'
    roundId: uint64
    player: c.Address
    outcome: Outcome
    hitCard: uint8 | null
    choice: Choice | null
    bet: coins
    amount: coins
}

export const RoundEnded = {
    PREFIX: 0x278c9b20,

    create(args: {
        roundId: uint64
        player: c.Address
        outcome: Outcome
        hitCard: uint8 | null
        choice: Choice | null
        bet: coins
        amount: coins
    }): RoundEnded {
        return {
            $: 'RoundEnded',
            ...args
        }
    },
    fromSlice(s: c.Slice): RoundEnded {
        loadAndCheckPrefix32(s, 0x278c9b20, 'RoundEnded');
        return {
            $: 'RoundEnded',
            roundId: s.loadUintBig(64),
            player: s.loadAddress(),
            outcome: Outcome.fromSlice(s),
            hitCard: s.loadBoolean() ? s.loadUintBig(8) : null,
            choice: s.loadBoolean() ? Choice.fromSlice(s) : null,
            bet: s.loadCoins(),
            amount: s.loadCoins(),
        }
    },
    store(self: RoundEnded, b: c.Builder): void {
        b.storeUint(0x278c9b20, 32);
        b.storeUint(self.roundId, 64);
        b.storeAddress(self.player);
        Outcome.store(self.outcome, b);
        storeTolkNullable<uint8>(self.hitCard, b,
            (v,b) => b.storeUint(v, 8)
        );
        storeTolkNullable<Choice>(self.choice, b, Choice.store);
        b.storeCoins(self.bet);
        b.storeCoins(self.amount);
    },
    toCell(self: RoundEnded): c.Cell {
        return makeCellFrom<RoundEnded>(self, RoundEnded.store);
    }
}

/**
 > struct (0x38d51734) TableWalletSet {
 >     wallet: address
 > }
 */
export interface TableWalletSet {
    readonly $: 'TableWalletSet'
    wallet: c.Address
}

export const TableWalletSet = {
    PREFIX: 0x38d51734,

    create(args: {
        wallet: c.Address
    }): TableWalletSet {
        return {
            $: 'TableWalletSet',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableWalletSet {
        loadAndCheckPrefix32(s, 0x38d51734, 'TableWalletSet');
        return {
            $: 'TableWalletSet',
            wallet: s.loadAddress(),
        }
    },
    store(self: TableWalletSet, b: c.Builder): void {
        b.storeUint(0x38d51734, 32);
        b.storeAddress(self.wallet);
    },
    toCell(self: TableWalletSet): c.Cell {
        return makeCellFrom<TableWalletSet>(self, TableWalletSet.store);
    }
}

/**
 > struct (0x722cb1a0) DepositAccepted {
 >     player: address
 >     amount: coins
 > }
 */
export interface DepositAccepted {
    readonly $: 'DepositAccepted'
    player: c.Address
    amount: coins
}

export const DepositAccepted = {
    PREFIX: 0x722cb1a0,

    create(args: {
        player: c.Address
        amount: coins
    }): DepositAccepted {
        return {
            $: 'DepositAccepted',
            ...args
        }
    },
    fromSlice(s: c.Slice): DepositAccepted {
        loadAndCheckPrefix32(s, 0x722cb1a0, 'DepositAccepted');
        return {
            $: 'DepositAccepted',
            player: s.loadAddress(),
            amount: s.loadCoins(),
        }
    },
    store(self: DepositAccepted, b: c.Builder): void {
        b.storeUint(0x722cb1a0, 32);
        b.storeAddress(self.player);
        b.storeCoins(self.amount);
    },
    toCell(self: DepositAccepted): c.Cell {
        return makeCellFrom<DepositAccepted>(self, DepositAccepted.store);
    }
}

/**
 > struct (0x9c080ee7) WithdrawSent {
 >     player: address
 >     amount: coins
 >     queryId: uint64
 > }
 */
export interface WithdrawSent {
    readonly $: 'WithdrawSent'
    player: c.Address
    amount: coins
    queryId: uint64
}

export const WithdrawSent = {
    PREFIX: 0x9c080ee7,

    create(args: {
        player: c.Address
        amount: coins
        queryId: uint64
    }): WithdrawSent {
        return {
            $: 'WithdrawSent',
            ...args
        }
    },
    fromSlice(s: c.Slice): WithdrawSent {
        loadAndCheckPrefix32(s, 0x9c080ee7, 'WithdrawSent');
        return {
            $: 'WithdrawSent',
            player: s.loadAddress(),
            amount: s.loadCoins(),
            queryId: s.loadUintBig(64),
        }
    },
    store(self: WithdrawSent, b: c.Builder): void {
        b.storeUint(0x9c080ee7, 32);
        b.storeAddress(self.player);
        b.storeCoins(self.amount);
        b.storeUint(self.queryId, 64);
    },
    toCell(self: WithdrawSent): c.Cell {
        return makeCellFrom<WithdrawSent>(self, WithdrawSent.store);
    }
}

/**
 > struct (0x55c40ab3) StrayJettons {
 >     amount: coins
 > }
 */
export interface StrayJettons {
    readonly $: 'StrayJettons'
    amount: coins
}

export const StrayJettons = {
    PREFIX: 0x55c40ab3,

    create(args: {
        amount: coins
    }): StrayJettons {
        return {
            $: 'StrayJettons',
            ...args
        }
    },
    fromSlice(s: c.Slice): StrayJettons {
        loadAndCheckPrefix32(s, 0x55c40ab3, 'StrayJettons');
        return {
            $: 'StrayJettons',
            amount: s.loadCoins(),
        }
    },
    store(self: StrayJettons, b: c.Builder): void {
        b.storeUint(0x55c40ab3, 32);
        b.storeCoins(self.amount);
    },
    toCell(self: StrayJettons): c.Cell {
        return makeCellFrom<StrayJettons>(self, StrayJettons.store);
    }
}

/**
 > struct (0xd3bf62bd) WithdrawReturned {
 >     player: address
 >     amount: coins
 >     queryId: uint64
 > }
 */
export interface WithdrawReturned {
    readonly $: 'WithdrawReturned'
    player: c.Address
    amount: coins
    queryId: uint64
}

export const WithdrawReturned = {
    PREFIX: 0xd3bf62bd,

    create(args: {
        player: c.Address
        amount: coins
        queryId: uint64
    }): WithdrawReturned {
        return {
            $: 'WithdrawReturned',
            ...args
        }
    },
    fromSlice(s: c.Slice): WithdrawReturned {
        loadAndCheckPrefix32(s, 0xd3bf62bd, 'WithdrawReturned');
        return {
            $: 'WithdrawReturned',
            player: s.loadAddress(),
            amount: s.loadCoins(),
            queryId: s.loadUintBig(64),
        }
    },
    store(self: WithdrawReturned, b: c.Builder): void {
        b.storeUint(0xd3bf62bd, 32);
        b.storeAddress(self.player);
        b.storeCoins(self.amount);
        b.storeUint(self.queryId, 64);
    },
    toCell(self: WithdrawReturned): c.Cell {
        return makeCellFrom<WithdrawReturned>(self, WithdrawReturned.store);
    }
}

/**
 > struct Shoe {
 >     cardsLeft: uint16
 >     counts: uint208
 > }
 */
export interface Shoe {
    readonly $: 'Shoe'
    cardsLeft: uint16
    counts: uint208
}

export const Shoe = {
    create(args: {
        cardsLeft: uint16
        counts: uint208
    }): Shoe {
        return {
            $: 'Shoe',
            ...args
        }
    },
    fromSlice(s: c.Slice): Shoe {
        return {
            $: 'Shoe',
            cardsLeft: s.loadUintBig(16),
            counts: s.loadUintBig(208),
        }
    },
    store(self: Shoe, b: c.Builder): void {
        b.storeUint(self.cardsLeft, 16);
        b.storeUint(self.counts, 208);
    },
    toCell(self: Shoe): c.Cell {
        return makeCellFrom<Shoe>(self, Shoe.store);
    }
}

/**
 > struct InFlightWithdraw {
 >     player: address
 >     amount: coins
 >     sentAt: uint32
 > }
 */
export interface InFlightWithdraw {
    readonly $: 'InFlightWithdraw'
    player: c.Address
    amount: coins
    sentAt: uint32
}

export const InFlightWithdraw = {
    create(args: {
        player: c.Address
        amount: coins
        sentAt: uint32
    }): InFlightWithdraw {
        return {
            $: 'InFlightWithdraw',
            ...args
        }
    },
    fromSlice(s: c.Slice): InFlightWithdraw {
        return {
            $: 'InFlightWithdraw',
            player: s.loadAddress(),
            amount: s.loadCoins(),
            sentAt: s.loadUintBig(32),
        }
    },
    store(self: InFlightWithdraw, b: c.Builder): void {
        b.storeAddress(self.player);
        b.storeCoins(self.amount);
        b.storeUint(self.sentAt, 32);
    },
    toCell(self: InFlightWithdraw): c.Cell {
        return makeCellFrom<InFlightWithdraw>(self, InFlightWithdraw.store);
    }
}

/**
 > struct Ledger {
 >     tableWallet: address?
 >     balances: map<address, coins>
 >     pot: coins
 >     acceptedTotal: coins
 >     withdrawnTotal: coins
 >     nextQueryId: uint64
 >     withdrawsInFlight: map<uint64, InFlightWithdraw>
 > }
 */
export interface Ledger {
    readonly $: 'Ledger'
    tableWallet: c.Address | null
    balances: c.Dictionary<c.Address, coins>
    pot: coins
    acceptedTotal: coins
    withdrawnTotal: coins
    nextQueryId: uint64
    withdrawsInFlight: c.Dictionary<uint64, InFlightWithdraw>
}

export const Ledger = {
    create(args: {
        tableWallet: c.Address | null
        balances: c.Dictionary<c.Address, coins>
        pot: coins
        acceptedTotal: coins
        withdrawnTotal: coins
        nextQueryId: uint64
        withdrawsInFlight: c.Dictionary<uint64, InFlightWithdraw>
    }): Ledger {
        return {
            $: 'Ledger',
            ...args
        }
    },
    fromSlice(s: c.Slice): Ledger {
        return {
            $: 'Ledger',
            tableWallet: s.loadMaybeAddress(),
            balances: c.Dictionary.load<c.Address, coins>(c.Dictionary.Keys.Address(), c.Dictionary.Values.BigVarUint(4), s),
            pot: s.loadCoins(),
            acceptedTotal: s.loadCoins(),
            withdrawnTotal: s.loadCoins(),
            nextQueryId: s.loadUintBig(64),
            withdrawsInFlight: c.Dictionary.load<uint64, InFlightWithdraw>(c.Dictionary.Keys.BigUint(64), createDictionaryValue<InFlightWithdraw>(InFlightWithdraw.fromSlice, InFlightWithdraw.store), s),
        }
    },
    store(self: Ledger, b: c.Builder): void {
        b.storeAddress(self.tableWallet);
        b.storeDict<c.Address, coins>(self.balances, c.Dictionary.Keys.Address(), c.Dictionary.Values.BigVarUint(4));
        b.storeCoins(self.pot);
        b.storeCoins(self.acceptedTotal);
        b.storeCoins(self.withdrawnTotal);
        b.storeUint(self.nextQueryId, 64);
        b.storeDict<uint64, InFlightWithdraw>(self.withdrawsInFlight, c.Dictionary.Keys.BigUint(64), createDictionaryValue<InFlightWithdraw>(InFlightWithdraw.fromSlice, InFlightWithdraw.store));
    },
    toCell(self: Ledger): c.Cell {
        return makeCellFrom<Ledger>(self, Ledger.store);
    }
}

/**
 > struct Seat {
 >     player: address
 >     paid: bool
 >     pendingSkip: bool
 >     timeoutCount: uint2
 > }
 */
export interface Seat {
    readonly $: 'Seat'
    player: c.Address
    paid: boolean
    pendingSkip: boolean
    timeoutCount: uint2
}

export const Seat = {
    create(args: {
        player: c.Address
        paid: boolean
        pendingSkip: boolean
        timeoutCount: uint2
    }): Seat {
        return {
            $: 'Seat',
            ...args
        }
    },
    fromSlice(s: c.Slice): Seat {
        return {
            $: 'Seat',
            player: s.loadAddress(),
            paid: s.loadBoolean(),
            pendingSkip: s.loadBoolean(),
            timeoutCount: s.loadUintBig(2),
        }
    },
    store(self: Seat, b: c.Builder): void {
        b.storeAddress(self.player);
        b.storeBit(self.paid);
        b.storeBit(self.pendingSkip);
        b.storeUint(self.timeoutCount, 2);
    },
    toCell(self: Seat): c.Cell {
        return makeCellFrom<Seat>(self, Seat.store);
    }
}

/**
 > struct Turn {
 >     seatKey: uint32
 >     gate1: uint8
 >     gate2: uint8
 >     deadline: uint32
 > }
 */
export interface Turn {
    readonly $: 'Turn'
    seatKey: uint32
    gate1: uint8
    gate2: uint8
    deadline: uint32
}

export const Turn = {
    create(args: {
        seatKey: uint32
        gate1: uint8
        gate2: uint8
        deadline: uint32
    }): Turn {
        return {
            $: 'Turn',
            ...args
        }
    },
    fromSlice(s: c.Slice): Turn {
        return {
            $: 'Turn',
            seatKey: s.loadUintBig(32),
            gate1: s.loadUintBig(8),
            gate2: s.loadUintBig(8),
            deadline: s.loadUintBig(32),
        }
    },
    store(self: Turn, b: c.Builder): void {
        b.storeUint(self.seatKey, 32);
        b.storeUint(self.gate1, 8);
        b.storeUint(self.gate2, 8);
        b.storeUint(self.deadline, 32);
    },
    toCell(self: Turn): c.Cell {
        return makeCellFrom<Turn>(self, Turn.store);
    }
}

/**
 > struct GameState {
 >     seats: map<uint32, Seat>
 >     nextSeatKey: uint32
 >     cursor: uint32
 >     roundId: uint64
 >     turn: Turn?
 >     shoe: Shoe
 > }
 */
export interface GameState {
    readonly $: 'GameState'
    seats: c.Dictionary<uint32, Seat>
    nextSeatKey: uint32
    cursor: uint32
    roundId: uint64
    turn: Turn | null
    shoe: Shoe
}

export const GameState = {
    create(args: {
        seats: c.Dictionary<uint32, Seat>
        nextSeatKey: uint32
        cursor: uint32
        roundId: uint64
        turn: Turn | null
        shoe: Shoe
    }): GameState {
        return {
            $: 'GameState',
            ...args
        }
    },
    fromSlice(s: c.Slice): GameState {
        return {
            $: 'GameState',
            seats: c.Dictionary.load<uint32, Seat>(c.Dictionary.Keys.BigUint(32), createDictionaryValue<Seat>(Seat.fromSlice, Seat.store), s),
            nextSeatKey: s.loadUintBig(32),
            cursor: s.loadUintBig(32),
            roundId: s.loadUintBig(64),
            turn: s.loadBoolean() ? Turn.fromSlice(s) : null,
            shoe: Shoe.fromSlice(s),
        }
    },
    store(self: GameState, b: c.Builder): void {
        b.storeDict<uint32, Seat>(self.seats, c.Dictionary.Keys.BigUint(32), createDictionaryValue<Seat>(Seat.fromSlice, Seat.store));
        b.storeUint(self.nextSeatKey, 32);
        b.storeUint(self.cursor, 32);
        b.storeUint(self.roundId, 64);
        storeTolkNullable<Turn>(self.turn, b, Turn.store);
        Shoe.store(self.shoe, b);
    },
    toCell(self: GameState): c.Cell {
        return makeCellFrom<GameState>(self, GameState.store);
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
 > struct TableOrigin {
 >     lobby: address
 >     tableIndex: uint64
 > }
 */
export interface TableOrigin {
    readonly $: 'TableOrigin'
    lobby: c.Address
    tableIndex: uint64
}

export const TableOrigin = {
    create(args: {
        lobby: c.Address
        tableIndex: uint64
    }): TableOrigin {
        return {
            $: 'TableOrigin',
            ...args
        }
    },
    fromSlice(s: c.Slice): TableOrigin {
        return {
            $: 'TableOrigin',
            lobby: s.loadAddress(),
            tableIndex: s.loadUintBig(64),
        }
    },
    store(self: TableOrigin, b: c.Builder): void {
        b.storeAddress(self.lobby);
        b.storeUint(self.tableIndex, 64);
    },
    toCell(self: TableOrigin): c.Cell {
        return makeCellFrom<TableOrigin>(self, TableOrigin.store);
    }
}

/**
 > struct TableConfig {
 >     version: Version
 >     origin: Cell<TableOrigin>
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
    origin: CellRef<TableOrigin>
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
        origin: CellRef<TableOrigin>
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
            origin: loadCellRef<TableOrigin>(s, TableOrigin.fromSlice),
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
        storeCellRef<TableOrigin>(self.origin, b, TableOrigin.store);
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

/**
 > struct NextCards {
 >     count: uint8
 >     values: bits192
 > }
 */
export interface NextCards {
    readonly $: 'NextCards'
    count: uint8
    values: bits192
}

export const NextCards = {
    create(args: {
        count: uint8
        values: bits192
    }): NextCards {
        return {
            $: 'NextCards',
            ...args
        }
    },
    fromSlice(s: c.Slice): NextCards {
        return {
            $: 'NextCards',
            count: s.loadUintBig(8),
            values: loadTolkBitsN(s, 192),
        }
    },
    store(self: NextCards, b: c.Builder): void {
        b.storeUint(self.count, 8);
        storeTolkBitsN(self.values, 192, b);
    },
    toCell(self: NextCards): c.Cell {
        return makeCellFrom<NextCards>(self, NextCards.store);
    }
}

/**
 > struct (0x2c5f763e) SetNextCards {
 >     cards: Cell<NextCards>
 > }
 */
export interface SetNextCards {
    readonly $: 'SetNextCards'
    cards: CellRef<NextCards>
}

export const SetNextCards = {
    PREFIX: 0x2c5f763e,

    create(args: {
        cards: CellRef<NextCards>
    }): SetNextCards {
        return {
            $: 'SetNextCards',
            ...args
        }
    },
    fromSlice(s: c.Slice): SetNextCards {
        loadAndCheckPrefix32(s, 0x2c5f763e, 'SetNextCards');
        return {
            $: 'SetNextCards',
            cards: loadCellRef<NextCards>(s, NextCards.fromSlice),
        }
    },
    store(self: SetNextCards, b: c.Builder): void {
        b.storeUint(0x2c5f763e, 32);
        storeCellRef<NextCards>(self.cards, b, NextCards.store);
    },
    toCell(self: SetNextCards): c.Cell {
        return makeCellFrom<SetNextCards>(self, SetNextCards.store);
    }
}

/**
 > struct TestTableStorage {
 >     config: Cell<TableConfig>
 >     ledger: Cell<Ledger>
 >     game: Cell<GameState>
 >     nextCards: cell
 > }
 */
export interface TestTableStorage {
    readonly $: 'TestTableStorage'
    config: CellRef<TableConfig>
    ledger: CellRef<Ledger>
    game: CellRef<GameState>
    nextCards: c.Cell
}

export const TestTableStorage = {
    create(args: {
        config: CellRef<TableConfig>
        ledger: CellRef<Ledger>
        game: CellRef<GameState>
        nextCards: c.Cell
    }): TestTableStorage {
        return {
            $: 'TestTableStorage',
            ...args
        }
    },
    fromSlice(s: c.Slice): TestTableStorage {
        return {
            $: 'TestTableStorage',
            config: loadCellRef<TableConfig>(s, TableConfig.fromSlice),
            ledger: loadCellRef<Ledger>(s, Ledger.fromSlice),
            game: loadCellRef<GameState>(s, GameState.fromSlice),
            nextCards: s.loadRef(),
        }
    },
    store(self: TestTableStorage, b: c.Builder): void {
        storeCellRef<TableConfig>(self.config, b, TableConfig.store);
        storeCellRef<Ledger>(self.ledger, b, Ledger.store);
        storeCellRef<GameState>(self.game, b, GameState.store);
        b.storeRef(self.nextCards);
    },
    toCell(self: TestTableStorage): c.Cell {
        return makeCellFrom<TestTableStorage>(self, TestTableStorage.store);
    }
}

/**
 > type ForwardPayloadRemainder = RemainingBitsAndRefs
 */
export type ForwardPayloadRemainder = RemainingBitsAndRefs

export const ForwardPayloadRemainder = {
    fromSlice(s: c.Slice): ForwardPayloadRemainder {
        return loadTolkRemaining(s);
    },
    store(self: ForwardPayloadRemainder, b: c.Builder): void {
        storeTolkRemaining(self, b);
    },
    toCell(self: ForwardPayloadRemainder): c.Cell {
        return makeCellFrom<ForwardPayloadRemainder>(self, ForwardPayloadRemainder.store);
    }
}

/**
 > struct (0b0) PayloadInline {
 >     value: RemainingBitsAndRefs
 > }
 */
export interface PayloadInline {
    readonly $: 'PayloadInline'
    value: RemainingBitsAndRefs
}

export const PayloadInline = {
    PREFIX: 0b0,

    create(args: {
        value: RemainingBitsAndRefs
    }): PayloadInline {
        return {
            $: 'PayloadInline',
            ...args
        }
    },
    fromSlice(s: c.Slice): PayloadInline {
        loadAndCheckPrefix(s, 0b0, 1, 'PayloadInline');
        return {
            $: 'PayloadInline',
            value: loadTolkRemaining(s),
        }
    },
    store(self: PayloadInline, b: c.Builder): void {
        b.storeUint(0b0, 1);
        storeTolkRemaining(self.value, b);
    },
    toCell(self: PayloadInline): c.Cell {
        return makeCellFrom<PayloadInline>(self, PayloadInline.store);
    }
}

/**
 > struct (0b1) PayloadInRef {
 >     value: Cell<RemainingBitsAndRefs>
 > }
 */
export interface PayloadInRef {
    readonly $: 'PayloadInRef'
    value: CellRef<RemainingBitsAndRefs>
}

export const PayloadInRef = {
    PREFIX: 0b1,

    create(args: {
        value: CellRef<RemainingBitsAndRefs>
    }): PayloadInRef {
        return {
            $: 'PayloadInRef',
            ...args
        }
    },
    fromSlice(s: c.Slice): PayloadInRef {
        loadAndCheckPrefix(s, 0b1, 1, 'PayloadInRef');
        return {
            $: 'PayloadInRef',
            value: loadCellRef<RemainingBitsAndRefs>(s, loadTolkRemaining),
        }
    },
    store(self: PayloadInRef, b: c.Builder): void {
        b.storeUint(0b1, 1);
        storeCellRef<RemainingBitsAndRefs>(self.value, b, storeTolkRemaining);
    },
    toCell(self: PayloadInRef): c.Cell {
        return makeCellFrom<PayloadInRef>(self, PayloadInRef.store);
    }
}

/**
 > struct (0x0f8a7ea5) AskToTransfer {
 >     queryId: uint64
 >     jettonAmount: coins
 >     transferRecipient: address
 >     sendExcessesTo: address?
 >     customPayload: cell?
 >     forwardTonAmount: coins
 >     forwardPayload: ForwardPayloadRemainder
 > }
 */
export interface AskToTransfer {
    readonly $: 'AskToTransfer'
    queryId: uint64
    jettonAmount: coins
    transferRecipient: c.Address
    sendExcessesTo: c.Address | null
    customPayload: c.Cell | null
    forwardTonAmount: coins
    forwardPayload: PayloadInline | PayloadInRef
}

export const AskToTransfer = {
    PREFIX: 0x0f8a7ea5,

    create(args: {
        queryId: uint64
        jettonAmount: coins
        transferRecipient: c.Address
        sendExcessesTo: c.Address | null
        customPayload: c.Cell | null
        forwardTonAmount: coins
        forwardPayload: PayloadInline | PayloadInRef
    }): AskToTransfer {
        return {
            $: 'AskToTransfer',
            ...args
        }
    },
    fromSlice(s: c.Slice): AskToTransfer {
        loadAndCheckPrefix32(s, 0x0f8a7ea5, 'AskToTransfer');
        return {
            $: 'AskToTransfer',
            queryId: s.loadUintBig(64),
            jettonAmount: s.loadCoins(),
            transferRecipient: s.loadAddress(),
            sendExcessesTo: s.loadMaybeAddress(),
            customPayload: s.loadBoolean() ? s.loadRef() : null,
            forwardTonAmount: s.loadCoins(),
            forwardPayload: lookupPrefix(s, 0b0, 1) ? PayloadInline.fromSlice(s) :
                lookupPrefix(s, 0b1, 1) ? PayloadInRef.fromSlice(s) :
                throwNonePrefixMatch('AskToTransfer.forwardPayload'),
        }
    },
    store(self: AskToTransfer, b: c.Builder): void {
        b.storeUint(0x0f8a7ea5, 32);
        b.storeUint(self.queryId, 64);
        b.storeCoins(self.jettonAmount);
        b.storeAddress(self.transferRecipient);
        b.storeAddress(self.sendExcessesTo);
        storeTolkNullable<c.Cell>(self.customPayload, b,
            (v,b) => b.storeRef(v)
        );
        b.storeCoins(self.forwardTonAmount);
        switch (self.forwardPayload.$) {
            case 'PayloadInline':
                PayloadInline.store(self.forwardPayload, b);
                break;
            case 'PayloadInRef':
                PayloadInRef.store(self.forwardPayload, b);
                break;
        }
    },
    toCell(self: AskToTransfer): c.Cell {
        return makeCellFrom<AskToTransfer>(self, AskToTransfer.store);
    }
}

/**
 > struct (0x7362d09c) TransferNotificationForRecipient {
 >     queryId: uint64
 >     jettonAmount: coins
 >     transferInitiator: address?
 >     forwardPayload: ForwardPayloadRemainder
 > }
 */
export interface TransferNotificationForRecipient {
    readonly $: 'TransferNotificationForRecipient'
    queryId: uint64
    jettonAmount: coins
    transferInitiator: c.Address | null
    forwardPayload: PayloadInline | PayloadInRef
}

export const TransferNotificationForRecipient = {
    PREFIX: 0x7362d09c,

    create(args: {
        queryId: uint64
        jettonAmount: coins
        transferInitiator: c.Address | null
        forwardPayload: PayloadInline | PayloadInRef
    }): TransferNotificationForRecipient {
        return {
            $: 'TransferNotificationForRecipient',
            ...args
        }
    },
    fromSlice(s: c.Slice): TransferNotificationForRecipient {
        loadAndCheckPrefix32(s, 0x7362d09c, 'TransferNotificationForRecipient');
        return {
            $: 'TransferNotificationForRecipient',
            queryId: s.loadUintBig(64),
            jettonAmount: s.loadCoins(),
            transferInitiator: s.loadMaybeAddress(),
            forwardPayload: lookupPrefix(s, 0b0, 1) ? PayloadInline.fromSlice(s) :
                lookupPrefix(s, 0b1, 1) ? PayloadInRef.fromSlice(s) :
                throwNonePrefixMatch('TransferNotificationForRecipient.forwardPayload'),
        }
    },
    store(self: TransferNotificationForRecipient, b: c.Builder): void {
        b.storeUint(0x7362d09c, 32);
        b.storeUint(self.queryId, 64);
        b.storeCoins(self.jettonAmount);
        b.storeAddress(self.transferInitiator);
        switch (self.forwardPayload.$) {
            case 'PayloadInline':
                PayloadInline.store(self.forwardPayload, b);
                break;
            case 'PayloadInRef':
                PayloadInRef.store(self.forwardPayload, b);
                break;
        }
    },
    toCell(self: TransferNotificationForRecipient): c.Cell {
        return makeCellFrom<TransferNotificationForRecipient>(self, TransferNotificationForRecipient.store);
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
 > struct (0x2c76b973) RequestWalletAddress {
 >     queryId: uint64
 >     ownerAddress: address
 >     includeOwnerAddress: bool
 > }
 */
export interface RequestWalletAddress {
    readonly $: 'RequestWalletAddress'
    queryId: uint64
    ownerAddress: c.Address
    includeOwnerAddress: boolean
}

export const RequestWalletAddress = {
    PREFIX: 0x2c76b973,

    create(args: {
        queryId: uint64
        ownerAddress: c.Address
        includeOwnerAddress: boolean
    }): RequestWalletAddress {
        return {
            $: 'RequestWalletAddress',
            ...args
        }
    },
    fromSlice(s: c.Slice): RequestWalletAddress {
        loadAndCheckPrefix32(s, 0x2c76b973, 'RequestWalletAddress');
        return {
            $: 'RequestWalletAddress',
            queryId: s.loadUintBig(64),
            ownerAddress: s.loadAddress(),
            includeOwnerAddress: s.loadBoolean(),
        }
    },
    store(self: RequestWalletAddress, b: c.Builder): void {
        b.storeUint(0x2c76b973, 32);
        b.storeUint(self.queryId, 64);
        b.storeAddress(self.ownerAddress);
        b.storeBit(self.includeOwnerAddress);
    },
    toCell(self: RequestWalletAddress): c.Cell {
        return makeCellFrom<RequestWalletAddress>(self, RequestWalletAddress.store);
    }
}

/**
 > struct (0xd1735400) ResponseWalletAddress {
 >     queryId: uint64
 >     jettonWalletAddress: address?
 >     ownerAddress: Cell<address>?
 > }
 */
export interface ResponseWalletAddress {
    readonly $: 'ResponseWalletAddress'
    queryId: uint64
    jettonWalletAddress: c.Address | null
    ownerAddress: CellRef<c.Address> | null
}

export const ResponseWalletAddress = {
    PREFIX: 0xd1735400,

    create(args: {
        queryId: uint64
        jettonWalletAddress: c.Address | null
        ownerAddress: CellRef<c.Address> | null
    }): ResponseWalletAddress {
        return {
            $: 'ResponseWalletAddress',
            ...args
        }
    },
    fromSlice(s: c.Slice): ResponseWalletAddress {
        loadAndCheckPrefix32(s, 0xd1735400, 'ResponseWalletAddress');
        return {
            $: 'ResponseWalletAddress',
            queryId: s.loadUintBig(64),
            jettonWalletAddress: s.loadMaybeAddress(),
            ownerAddress: s.loadBoolean() ? loadCellRef<c.Address>(s,
                (s) => s.loadAddress()
            ) : null,
        }
    },
    store(self: ResponseWalletAddress, b: c.Builder): void {
        b.storeUint(0xd1735400, 32);
        b.storeUint(self.queryId, 64);
        b.storeAddress(self.jettonWalletAddress);
        storeTolkNullable<CellRef<c.Address>>(self.ownerAddress, b,
            (v,b) => { storeCellRef<c.Address>(v, b,
                (v,b) => b.storeAddress(v)
            ); }
        );
    },
    toCell(self: ResponseWalletAddress): c.Cell {
        return makeCellFrom<ResponseWalletAddress>(self, ResponseWalletAddress.store);
    }
}

/**
 > enum Choice { 2 variants }
 */
export type Choice = bigint

export const Choice = {
    Low: 0n,
    High: 1n,

    fromSlice(s: c.Slice): Choice {
        return s.loadUintBig(1);
    },
    store(self: Choice, b: c.Builder): void {
        b.storeUint(self, 1);
    },
    toCell(self: Choice): c.Cell {
        return makeCellFrom<Choice>(self, Choice.store);
    }
}

/**
 > enum Outcome { 8 variants }
 */
export type Outcome = bigint

export const Outcome = {
    Adjacent: 0n,
    Win: 1n,
    Lose: 2n,
    Post: 3n,
    SameRank: 4n,
    Pass: 5n,
    Timeout: 6n,
    Leave: 7n,

    fromSlice(s: c.Slice): Outcome {
        return s.loadUintBig(3);
    },
    store(self: Outcome, b: c.Builder): void {
        b.storeUint(self, 3);
    },
    toCell(self: Outcome): c.Cell {
        return makeCellFrom<Outcome>(self, Outcome.store);
    }
}

// ————————————————————————————————————————————
//    class TestGameTable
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

export class TestGameTable implements c.Contract {
    static CodeCell = c.Cell.fromBase64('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MpEBmwGkUR6AIPR8b6Uy6DBWHrny5LIggguThwC+8uRMIcj6Us+EIFQgzoAg9EMrpIsCyM+HIM6CEETzh7bPC4FSMPpSHcsfyXD7ACSRcOMOklcg4w34J28QUAyhcLYJckJDRAO41ywi041+pI9N1ywljC6d1OMPChEbChERERoREQoRGQoREREYEREKERcKERERFhERChEVChERERQREQoREwoRERESEREKEREKChEQChCvEK4QrRCsEKvjDQkRHQlGR0gAPHAhgCD0hm+lMpEBmwGkURKAIPR8b6Uy6DBWFLrDAAH+ERwRHhEcERsRHREbERoRHBEaERkRGxEZERgRGhEYERcRGREXERYRGBEWERURFxEVERQRFhEUERMRFRETERMRFBETERIRExESEREREhERERAREREQDxEQDxDvEN4MAhEfAgERHwERIPAFCxEfCwERHgEMER0MERMRHBETDBEbDEUAXPsCyM+FCBv6Uo0GgAAAAAAAAAAAAAAAAABqmTttgAAAAAAAAABAzxbJgQCC+wAAdhETERoREwwRGQwRExEYERMMERcMERMRFhETDBEVDBETERQREwwREwwMERIMDBERDAwREAwQzxDOEM0BAf4wBfLlFFOMgCD0DvKJ+kjSANIA0wEx0VMkxwXy5RX4I1AJufLlFhEi1ywljC6d1PK/+gDTAAGS0wCSbQHi0SFWGr7y5XghVhS78uV5IlYVgQEL9ApvoZP6ANGSMHDiK4ANqQgrgA2pCLpzcuMEI6i+8uV6KoANqQgqgA2pCLogSQM01ywjchPY1I8J1ywid+JgdOMP4w0RHBEdERxRUlMD8DBXIVR8ulR8ulR8uixWKSzwAyBu8tSxIYILk4cAvvLkTCXDAJVTkLrDAJFw4iDjAA6AIPRbMIsCyM+HIM6CEDKq0+/PC4FSMPpSz4SAyXD7AA2SVyDjDfgnbxABESChcLYJcvsCyM+FCAERHwH6UonPFsmBAIL7AGRlZgT6s5F/lSFus8MA4vLleySCEAQsHYC+8uRMUnBWJFQQitoyIaoBrgERJQGhCKUMgA2pCAuADakIIYANqQhTwbqOM1PBtghQ0rYJU8G6kX+VU8C6wwDills6cyKqAI4VUsK8lBu5wwCTMDpw4pNxIqOSciLi4uMNIML/4w8kVhZKS0xNAFAxUwu6ljA6dCKnA44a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');

    static Errors = {
        'TableError.NotInitialState': 1004,
        'TableError.NotEnoughTon': 1100,
        'TableError.AlreadySeated': 1200,
        'TableError.NotSeated': 1201,
        'TableError.TableFull': 1202,
        'TableError.NoTurn': 1300,
        'TableError.NotOnTurn': 1301,
        'TableError.TurnExpired': 1302,
        'TableError.TurnNotExpired': 1303,
        'TableError.WrongRoundId': 1304,
        'TableError.NotMaintainer': 1305,
        'TableError.BetBelowBlind': 1400,
        'TableError.BetAbovePot': 1401,
        'TableError.BalanceTooLow': 1402,
        'TableError.ChoiceMissing': 1403,
        'TableError.SeatedWithdraw': 1500,
        'TableError.AboveBalance': 1501,
        'TableError.WalletUnknown': 1502,
        'TableError.WrongWorkchain': 1503,
        'TableError.NotTableWallet': 1600,
        'TableError.NotJettonMaster': 1601,
        'TableError.WalletKnown': 1602,
        'TestTableError.QueueTooLong': 1700,
        'TestTableError.CardValue': 1701,
        'TestTableError.NotInShoe': 1702,
    }

    readonly address: c.Address
    readonly init: { code: c.Cell, data: c.Cell } | undefined

    protected constructor(address: c.Address, init?: { code: c.Cell, data: c.Cell }) {
        this.address = address;
        this.init = init;
    }

    static fromAddress(address: c.Address) {
        return new TestGameTable(address);
    }

    static fromStorage(emptyStorage: {
        config: CellRef<TableConfig>
        ledger: CellRef<Ledger>
        game: CellRef<GameState>
        nextCards: c.Cell
    }, deployedOptions?: DeployedAddrOptions) {
        const initialState = {
            code: deployedOptions?.overrideContractCode ?? TestGameTable.CodeCell,
            data: TestTableStorage.toCell(TestTableStorage.create(emptyStorage)),
        };
        const address = calculateDeployedAddress(initialState.code, initialState.data, deployedOptions ?? {});
        return new TestGameTable(address, initialState);
    }

    static createCellOfInitTable(body: {
    }) {
        return InitTable.toCell(InitTable.create());
    }

    static createCellOfJoin(body: {
    }) {
        return Join.toCell(Join.create());
    }

    static createCellOfLeave(body: {
    }) {
        return Leave.toCell(Leave.create());
    }

    static createCellOfShoot(body: {
        bet: coins
        choice: Choice | null
    }) {
        return Shoot.toCell(Shoot.create(body));
    }

    static createCellOfPass(body: {
    }) {
        return Pass.toCell(Pass.create());
    }

    static createCellOfTimeout(body: {
        roundId: uint64
    }) {
        return Timeout.toCell(Timeout.create(body));
    }

    static createCellOfWithdraw(body: {
        amount: coins
    }) {
        return Withdraw.toCell(Withdraw.create(body));
    }

    static createCellOfTransferNotificationForRecipient(body: {
        queryId: uint64
        jettonAmount: coins
        transferInitiator: c.Address | null
        forwardPayload: PayloadInline | PayloadInRef
    }) {
        return TransferNotificationForRecipient.toCell(TransferNotificationForRecipient.create(body));
    }

    static createCellOfResponseWalletAddress(body: {
        queryId: uint64
        jettonWalletAddress: c.Address | null
        ownerAddress: CellRef<c.Address> | null
    }) {
        return ResponseWalletAddress.toCell(ResponseWalletAddress.create(body));
    }

    static createCellOfSetNextCards(body: {
        cards: CellRef<NextCards>
    }) {
        return SetNextCards.toCell(SetNextCards.create(body));
    }

    async sendDeploy(provider: ContractProvider, via: Sender, msgValue: coins, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: c.Cell.EMPTY,
            ...extraOptions
        });
    }

    async sendInitTable(provider: ContractProvider, via: Sender, msgValue: coins, body: {
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: InitTable.toCell(InitTable.create()),
            ...extraOptions
        });
    }

    async sendJoin(provider: ContractProvider, via: Sender, msgValue: coins, body: {
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Join.toCell(Join.create()),
            ...extraOptions
        });
    }

    async sendLeave(provider: ContractProvider, via: Sender, msgValue: coins, body: {
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Leave.toCell(Leave.create()),
            ...extraOptions
        });
    }

    async sendShoot(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        bet: coins
        choice: Choice | null
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Shoot.toCell(Shoot.create(body)),
            ...extraOptions
        });
    }

    async sendPass(provider: ContractProvider, via: Sender, msgValue: coins, body: {
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Pass.toCell(Pass.create()),
            ...extraOptions
        });
    }

    async sendTimeout(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        roundId: uint64
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Timeout.toCell(Timeout.create(body)),
            ...extraOptions
        });
    }

    async sendWithdraw(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        amount: coins
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: Withdraw.toCell(Withdraw.create(body)),
            ...extraOptions
        });
    }

    async sendTransferNotificationForRecipient(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        queryId: uint64
        jettonAmount: coins
        transferInitiator: c.Address | null
        forwardPayload: PayloadInline | PayloadInRef
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: TransferNotificationForRecipient.toCell(TransferNotificationForRecipient.create(body)),
            ...extraOptions
        });
    }

    async sendResponseWalletAddress(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        queryId: uint64
        jettonWalletAddress: c.Address | null
        ownerAddress: CellRef<c.Address> | null
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: ResponseWalletAddress.toCell(ResponseWalletAddress.create(body)),
            ...extraOptions
        });
    }

    async sendSetNextCards(provider: ContractProvider, via: Sender, msgValue: coins, body: {
        cards: CellRef<NextCards>
    }, extraOptions?: ExtraSendOptions) {
        return provider.internal(via, {
            value: msgValue,
            body: SetNextCards.toCell(SetNextCards.create(body)),
            ...extraOptions
        });
    }

    async getUpkeepState(provider: ContractProvider): Promise<UpkeepState> {
        const r = StackReader.fromGetMethod(3, await provider.get('get_upkeep_state', []));
        return ({
            $: 'UpkeepState',
            roundId: r.readBigInt(),
            playerOnTurn: r.readNullable<c.Address>(
                (r) => r.readSlice().loadAddress()
            ),
            turnDeadline: r.readBigInt(),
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

    async getConfig(provider: ContractProvider): Promise<TableConfig> {
        const r = StackReader.fromGetMethod(11, await provider.get('get_config', []));
        return ({
            $: 'TableConfig',
            version: ({
                $: 'Version',
                major: r.readBigInt(),
                minor: r.readBigInt(),
                patch: r.readBigInt(),
            }),
            origin: r.readCellRef<TableOrigin>(TableOrigin.fromSlice),
            jettonMaster: r.readSlice().loadAddress(),
            maintainer: r.readSlice().loadAddress(),
            blind: r.readBigInt(),
            turnTime: r.readBigInt(),
            deckCount: r.readBigInt(),
            minPlayers: r.readBigInt(),
            maxSeats: r.readBigInt(),
        });
    }

    async getTableWallet(provider: ContractProvider): Promise<c.Address | null> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_table_wallet', []));
        return r.readNullable<c.Address>(
            (r) => r.readSlice().loadAddress()
        );
    }

    async getLedger(provider: ContractProvider): Promise<LedgerView> {
        const r = StackReader.fromGetMethod(3, await provider.get('get_ledger', []));
        return ({
            $: 'LedgerView',
            pot: r.readBigInt(),
            acceptedTotal: r.readBigInt(),
            withdrawnTotal: r.readBigInt(),
        });
    }

    async getBalances(provider: ContractProvider): Promise<c.Dictionary<c.Address, coins>> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_balances', []));
        return r.readDictionary<c.Address, coins>(c.Dictionary.Keys.Address(), c.Dictionary.Values.BigVarUint(4));
    }

    async getBalance(provider: ContractProvider, player: c.Address): Promise<coins> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_balance', [
            { type: 'slice', cell: makeCellFrom<c.Address>(player,
                (v,b) => b.storeAddress(v)
            ) },
        ]));
        return r.readBigInt();
    }

    async getSeats(provider: ContractProvider): Promise<c.Dictionary<uint32, Seat>> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_seats', []));
        return r.readDictionary<uint32, Seat>(c.Dictionary.Keys.BigUint(32), createDictionaryValue<Seat>(Seat.fromSlice, Seat.store));
    }

    async getRound(provider: ContractProvider): Promise<RoundView> {
        const r = StackReader.fromGetMethod(8, await provider.get('get_round', []));
        return ({
            $: 'RoundView',
            roundId: r.readBigInt(),
            turn: r.readWideNullable<TurnView>(6,
                (r) => ({
                    $: 'TurnView',
                    seatKey: r.readBigInt(),
                    player: r.readSlice().loadAddress(),
                    gate1: r.readBigInt(),
                    gate2: r.readBigInt(),
                    deadline: r.readBigInt(),
                })
            ),
            cursor: r.readBigInt(),
        });
    }

    async getShoe(provider: ContractProvider): Promise<ShoeView> {
        const r = StackReader.fromGetMethod(2, await provider.get('get_shoe', []));
        return ({
            $: 'ShoeView',
            cardsLeft: r.readBigInt(),
            fullSize: r.readBigInt(),
        });
    }

    async getWithdrawsInFlight(provider: ContractProvider): Promise<c.Dictionary<uint64, InFlightWithdraw>> {
        const r = StackReader.fromGetMethod(1, await provider.get('get_withdraws_in_flight', []));
        return r.readDictionary<uint64, InFlightWithdraw>(c.Dictionary.Keys.BigUint(64), createDictionaryValue<InFlightWithdraw>(InFlightWithdraw.fromSlice, InFlightWithdraw.store));
    }
}
