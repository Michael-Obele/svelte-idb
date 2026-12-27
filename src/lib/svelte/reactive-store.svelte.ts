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

/** Stores range/limit/offset as immutable fields and builds a live query at each terminal. */
class LiveQueryBuilder<T> implements ILiveQueryBuilder<T> {
	private store: IStore<T>;
	private storeName: string;
	private notifier: ChangeNotifier;
	private indexName: string;
	private range?: RangeSpec;
	private _limit?: number;
	private _offset?: number;

	constructor(
		store: IStore<T>,
		storeName: string,
		notifier: ChangeNotifier,
		indexName: string,
		range?: RangeSpec,
		limit?: number,
		offset?: number
	) {
		this.store = store;
		this.storeName = storeName;
		this.notifier = notifier;
		this.indexName = indexName;
		this.range = range;
		this._limit = limit;
		this._offset = offset;
	}

	private clone(range?: RangeSpec, limit?: number, offset?: number): LiveQueryBuilder<T> {
		return new LiveQueryBuilder<T>(
			this.store,
			this.storeName,
			this.notifier,
			this.indexName,
			range ?? this.range,
			limit ?? this._limit,
			offset ?? this._offset
		);
	}

	equals(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.clone({ type: 'equals', value });
	}

	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen: boolean = false,
		upperOpen: boolean = false
	): ILiveQueryBuilder<T> {
		return this.clone({ type: 'between', lower, upper, lowerOpen, upperOpen });
	}

	above(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.clone({ type: 'above', value });
	}

	aboveOrEqual(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.clone({ type: 'aboveOrEqual', value });
	}

	below(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.clone({ type: 'below', value });
	}

	belowOrEqual(value: IDBValidKey): ILiveQueryBuilder<T> {
		return this.clone({ type: 'belowOrEqual', value });
	}

	limit(n: number): ILiveQueryBuilder<T> {
		validateCount('limit', n);
		return this.clone(undefined, n);
	}

	offset(n: number): ILiveQueryBuilder<T> {
		validateCount('offset', n);
		return this.clone(undefined, undefined, n);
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
