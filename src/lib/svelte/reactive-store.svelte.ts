/**
 * svelte-idb — ReactiveStore<T>
 *
 * Extends Store<T> with live query methods:
 * liveAll(), liveGet(key), liveCount(), liveWhere(indexName)
 *
 * Must live in a .svelte.ts file for runes compilation.
 */

import type { IQueryBuilder, IStore, ILiveQuery } from '../core/types.js';
import type { ChangeNotifier } from '../core/change-notifier.js';
import { IDBError } from '../core/errors.js';
import { validateCount } from '../core/query-builder.js';
import { LiveQuery } from './live-query.svelte.js';

/** Plain description of an index range, applied via the core builder at query time. */
type RangeSpec =
	| { readonly type: 'equals'; readonly value: IDBValidKey }
	| {
			readonly type: 'between';
			readonly lower: IDBValidKey;
			readonly upper: IDBValidKey;
			readonly lowerOpen: boolean;
			readonly upperOpen: boolean;
	  }
	| {
			readonly type: 'above' | 'aboveOrEqual' | 'below' | 'belowOrEqual';
			readonly value: IDBValidKey;
	  };

/** Immutable chain mirroring IQueryBuilder, with live query terminals. */
export interface ILiveQueryBuilder<T> {
	equals(value: IDBValidKey): ILiveQueryBuilder<T>;
	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen?: boolean,
		upperOpen?: boolean
	): ILiveQueryBuilder<T>;
	above(value: IDBValidKey): ILiveQueryBuilder<T>;
	aboveOrEqual(value: IDBValidKey): ILiveQueryBuilder<T>;
	below(value: IDBValidKey): ILiveQueryBuilder<T>;
	belowOrEqual(value: IDBValidKey): ILiveQueryBuilder<T>;
	anyOf(values: IDBValidKey[]): ILiveQueryBuilder<T>;
	or(other: ILiveQueryBuilder<T>): ILiveQueryBuilder<T>;
	filter(predicate: (value: T) => boolean): ILiveQueryBuilder<T>;
	distinct(): ILiveQueryBuilder<T>;
	orderBy(keyPath: string): ILiveQueryBuilder<T>;
	reverse(): ILiveQueryBuilder<T>;
	limit(n: number): ILiveQueryBuilder<T>;
	offset(n: number): ILiveQueryBuilder<T>;
	toArray(): ILiveQuery<T[]>;
	first(): ILiveQuery<T | undefined>;
	count(): ILiveQuery<number>;
}

function applyRange<T>(builder: IQueryBuilder<T>, range?: RangeSpec): IQueryBuilder<T> {
	switch (range?.type) {
		case 'equals':
			return builder.equals(range.value);
		case 'between':
			return builder.between(range.lower, range.upper, range.lowerOpen, range.upperOpen);
		case 'above':
			return builder.above(range.value);
		case 'aboveOrEqual':
			return builder.aboveOrEqual(range.value);
		case 'below':
			return builder.below(range.value);
		case 'belowOrEqual':
			return builder.belowOrEqual(range.value);
		default:
			return builder;
	}
}

/** Stores range/pipeline state as immutable fields and builds a live query at each terminal. */
class LiveQueryBuilder<T> implements ILiveQueryBuilder<T> {
	private store: IStore<T>;
	private storeName: string;
	private notifier: ChangeNotifier;
	private indexName: string;
	private range?: RangeSpec;
	private _limit?: number;
	private _offset?: number;
	private _anyOf?: IDBValidKey[];
	private _orBuilders: Array<IQueryBuilder<T>>;
	private _filters: Array<(value: T) => boolean>;
	private _distinct: boolean;
	private _orderByKeyPath?: string;
	private _reverse: boolean;

	constructor(
		store: IStore<T>,
		storeName: string,
		notifier: ChangeNotifier,
		indexName: string,
		range?: RangeSpec,
		limit?: number,
		offset?: number,
		anyOfValues?: IDBValidKey[],
		orBuilders?: Array<IQueryBuilder<T>>,
		filters?: Array<(value: T) => boolean>,
		distinctFlag?: boolean,
		orderByKeyPath?: string,
		reverseFlag?: boolean
	) {
		this.store = store;
		this.storeName = storeName;
		this.notifier = notifier;
		this.indexName = indexName;
		this.range = range;
		this._limit = limit;
		this._offset = offset;
		this._anyOf = anyOfValues;
		this._orBuilders = orBuilders ? [...orBuilders] : [];
		this._filters = filters ? [...filters] : [];
		this._distinct = distinctFlag ?? false;
		this._orderByKeyPath = orderByKeyPath;
		this._reverse = reverseFlag ?? false;
	}

	private clone(patch: {
		range?: RangeSpec;
		clearRange?: boolean;
		limit?: number;
		offset?: number;
		anyOf?: IDBValidKey[];
		clearAnyOf?: boolean;
		orBuilders?: Array<IQueryBuilder<T>>;
		clearOr?: boolean;
		filters?: Array<(value: T) => boolean>;
		distinct?: boolean;
		orderByKeyPath?: string;
		reverse?: boolean;
	}): LiveQueryBuilder<T> {
		return new LiveQueryBuilder<T>(
			this.store,
			this.storeName,
			this.notifier,
			this.indexName,
			patch.clearRange ? undefined : (patch.range ?? this.range),
			patch.limit ?? this._limit,
			patch.offset ?? this._offset,
			patch.clearAnyOf ? undefined : (patch.anyOf ?? this._anyOf),
			patch.clearOr ? [] : (patch.orBuilders ?? this._orBuilders),
			patch.filters ?? this._filters,
			patch.distinct ?? this._distinct,
			patch.orderByKeyPath ?? this._orderByKeyPath,
			patch.reverse ?? this._reverse
		);
	}

	private rangeClone(range: RangeSpec): LiveQueryBuilder<T> {
		// Range methods clear anyOf and or-unions, and vice versa.
		return this.clone({ range, clearAnyOf: true, clearOr: true });
	}

	equals(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'equals', value });
	}

	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen: boolean = false,
		upperOpen: boolean = false
	): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'between', lower, upper, lowerOpen, upperOpen });
	}

	above(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'above', value });
	}

	aboveOrEqual(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'aboveOrEqual', value });
	}

	below(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'below', value });
	}

	belowOrEqual(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.rangeClone({ type: 'belowOrEqual', value });
	}

	anyOf(values: IDBValidKey[]): ILiveQueryBuilder<T> {
		return this.clone({ clearRange: true, anyOf: [...values], clearOr: true });
	}

	or(other: ILiveQueryBuilder<T>): ILiveQueryBuilder<T> {
		if (!(other instanceof LiveQueryBuilder)) {
			throw new IDBError(
				'[svelte-idb] or() requires a live query builder for the same store and index.'
			);
		}
		if (other.storeName !== this.storeName || other.indexName !== this.indexName) {
			throw new IDBError(
				`[svelte-idb] or() requires a builder for ${this.storeName}.where(${this.indexName}), got ${other.storeName}.where(${other.indexName}).`
			);
		}
		if (
			other._anyOf !== undefined ||
			other._orBuilders.length > 0 ||
			other._filters.length > 0 ||
			other._distinct ||
			other._orderByKeyPath !== undefined ||
			other._reverse
		) {
			throw new IDBError(
				'[svelte-idb] or() cannot union a builder carrying pipeline ops (anyOf/filter/distinct/orderBy/reverse).'
			);
		}
		return this.clone({ orBuilders: [...this._orBuilders, other.build()] });
	}

	filter(predicate: (value: T) => boolean): ILiveQueryBuilder<T> {
		return this.clone({ filters: [...this._filters, predicate] });
	}

	distinct(): ILiveQueryBuilder<T> {
		return this.clone({ distinct: true });
	}

	orderBy(keyPath: string): ILiveQueryBuilder<T> {
		return this.clone({ orderByKeyPath: keyPath });
	}

	reverse(): ILiveQueryBuilder<T> {
		return this.clone({ reverse: true });
	}

	limit(n: number): ILiveQueryBuilder<T> {
		validateCount('limit', n);
		return this.clone({ limit: n });
	}

	offset(n: number): ILiveQueryBuilder<T> {
		validateCount('offset', n);
		return this.clone({ offset: n });
	}

	toArray(): ILiveQuery<T[]> {
		return new LiveQuery<T[]>(() => this.build().toArray(), [this.storeName], this.notifier, []);
	}

	first(): ILiveQuery<T | undefined> {
		return new LiveQuery<T | undefined>(
			() => this.build().first(),
			[this.storeName],
			this.notifier,
			undefined
		);
	}

	count(): ILiveQuery<number> {
		return new LiveQuery<number>(() => this.build().count(), [this.storeName], this.notifier, 0);
	}

	private build(): IQueryBuilder<T> {
		let builder = applyRange(this.store.where(this.indexName), this.range);
		if (this._anyOf !== undefined) builder = builder.anyOf(this._anyOf);
		for (const other of this._orBuilders) builder = builder.or(other);
		for (const predicate of this._filters) builder = builder.filter(predicate);
		if (this._distinct) builder = builder.distinct();
		if (this._orderByKeyPath !== undefined) builder = builder.orderBy(this._orderByKeyPath);
		if (this._reverse) builder = builder.reverse();
		if (this._limit !== undefined) builder = builder.limit(this._limit);
		if (this._offset !== undefined) builder = builder.offset(this._offset);
		return builder;
	}
}

/**
 * Wraps a core Store<T> with Svelte 5 reactive live query methods.
 * @public
 */
export class ReactiveStore<T> {
	private store: IStore<T>;
	private notifier: ChangeNotifier;
	private _storeName: string;
	private transactionBound: boolean;

	constructor(
		store: IStore<T>,
		notifier: ChangeNotifier,
		options?: { transactionBound?: boolean }
	) {
		this.store = store;
		this.notifier = notifier;
		this._storeName = store.storeName;
		this.transactionBound = options?.transactionBound ?? false;
	}

	// Live queries bind to the underlying store; a tx-bound store dies on commit.
	private assertNotTransactionBound(method: string): void {
		if (this.transactionBound) {
			throw new Error(
				`[svelte-idb] ${method}() cannot be used on a transaction-scoped store; use the database-level store instead.`
			);
		}
	}

	// ─── Passthrough CRUD ─────────────────────────────────────

	get storeName(): string {
		return this._storeName;
	}

	add(value: T): Promise<IDBValidKey> {
		return this.store.add(value);
	}

	put(value: T): Promise<IDBValidKey> {
		return this.store.put(value);
	}

	addMany(values: T[]): Promise<IDBValidKey[]> {
		return this.store.addMany(values);
	}

	putMany(values: T[]): Promise<IDBValidKey[]> {
		return this.store.putMany(values);
	}

	get(key: IDBValidKey): Promise<T | undefined> {
		return this.store.get(key);
	}

	getAll(): Promise<T[]> {
		return this.store.getAll();
	}

	getAllFromIndex(
		indexName: string,
		query?: IDBValidKey | IDBKeyRange,
		count?: number
	): Promise<T[]> {
		return this.store.getAllFromIndex(indexName, query, count);
	}

	where(indexName: string): IQueryBuilder<T> {
		return this.store.where(indexName);
	}

	delete(key: IDBValidKey): Promise<void> {
		return this.store.delete(key);
	}

	deleteMany(keys: IDBValidKey[]): Promise<void> {
		return this.store.deleteMany(keys);
	}

	clear(): Promise<void> {
		return this.store.clear();
	}

	count(): Promise<number> {
		return this.store.count();
	}

	// ─── Live Queries ─────────────────────────────────────────

	/**
	 * Returns a reactive LiveQuery that auto-updates with all records.
	 */
	liveAll(): ILiveQuery<T[]> {
		this.assertNotTransactionBound('liveAll');
		return new LiveQuery<T[]>(() => this.store.getAll(), [this._storeName], this.notifier, []);
	}

	/**
	 * Returns a reactive LiveQuery for a single record by key.
	 */
	liveGet(key: IDBValidKey): ILiveQuery<T | undefined> {
		this.assertNotTransactionBound('liveGet');
		return new LiveQuery<T | undefined>(
			() => this.store.get(key),
			[this._storeName],
			this.notifier,
			undefined
		);
	}

	/**
	 * Returns a reactive LiveQuery for the record count.
	 */
	liveCount(): ILiveQuery<number> {
		this.assertNotTransactionBound('liveCount');
		return new LiveQuery<number>(() => this.store.count(), [this._storeName], this.notifier, 0);
	}

	/**
	 * Returns an immutable query builder whose terminals are reactive live queries.
	 */
	liveWhere(indexName: string): ILiveQueryBuilder<T> {
		this.assertNotTransactionBound('liveWhere');
		return new LiveQueryBuilder<T>(this.store, this._storeName, this.notifier, indexName);
	}
}
