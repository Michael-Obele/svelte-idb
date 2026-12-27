import type { EntityClass, IQueryBuilder } from './types.js';

import { IDBError, wrapIDBError } from './errors.js';

/** Revive a plain record as an entity instance (constructor never called). */
export function reviveEntity<T>(value: unknown, entityClass?: EntityClass): T {
	if (!entityClass || value === null || typeof value !== 'object') return value as T;
	const revived = Object.create(entityClass.prototype) as Record<string, unknown>;
	Object.assign(revived, value);
	return revived as T;
}

function keyRank(key: unknown): number {
	if (typeof key === 'number') return 0;
	if (key instanceof Date) return 1;
	if (typeof key === 'string') return 2;
	if (Array.isArray(key)) return 3;
	return 4;
}

/** Compare two IDB keys in IndexedDB key order (number < Date < string < array). */
export function compareKeys(a: unknown, b: unknown): number {
	if (a === b) return 0;
	const rankA = keyRank(a);
	const rankB = keyRank(b);
	if (rankA !== rankB) return rankA - rankB;

	if (typeof a === 'number' && typeof b === 'number') return a - b;
	if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
	if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : 1;
	if (Array.isArray(a) && Array.isArray(b)) {
		const len = Math.min(a.length, b.length);
		for (let i = 0; i < len; i++) {
			const cmp = compareKeys(a[i], b[i]);
			if (cmp !== 0) return cmp;
		}
		return a.length - b.length;
	}
	const sa = String(a);
	const sb = String(b);
	return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** orderBy value comparison: undefined last ascending, then sensible per type. */
function compareOrderValues(a: unknown, b: unknown): number {
	if (a === undefined && b === undefined) return 0;
	if (a === undefined) return 1;
	if (b === undefined) return -1;
	if (typeof a === 'number' && typeof b === 'number') return a - b;
	if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
	if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
	if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
	return compareKeys(a, b);
}

function valueAtPath(value: unknown, keyPath: string): unknown {
	let current: unknown = value;
	for (const part of keyPath.split('.')) {
		if (current === null || typeof current !== 'object') return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

interface PipelineEntry<T> {
	value: T;
	primaryKey: IDBValidKey;
	indexKey: IDBValidKey;
}

interface QueryState<T> {
	query?: IDBValidKey | IDBKeyRange;
	limit?: number;
	offset?: number;
	anyOf?: IDBValidKey[];
	orRanges: Array<IDBValidKey | IDBKeyRange | undefined>;
	filters: Array<(value: T) => boolean>;
	distinct: boolean;
	orderByKeyPath?: string;
	reverse: boolean;
}

/** @public */
export class QueryBuilder<T> implements IQueryBuilder<T> {
	private storeName: string;
	private indexName: string;
	private dbPromise: Promise<IDBDatabase>;
	private boundTx?: IDBTransaction;
	private entityClass?: EntityClass;
	private state: QueryState<T>;

	constructor(
		storeName: string,
		indexName: string,
		dbPromise: Promise<IDBDatabase>,
		query?: IDBValidKey | IDBKeyRange,
		limit?: number,
		offset?: number,
		boundTx?: IDBTransaction,
		entityClass?: EntityClass,
		state?: Partial<QueryState<T>>
	) {
		this.storeName = storeName;
		this.indexName = indexName;
		this.dbPromise = dbPromise;
		this.boundTx = boundTx;
		this.entityClass = entityClass;
		this.state = {
			query,
			limit,
			offset,
			anyOf: state?.anyOf,
			orRanges: state?.orRanges ? [...state.orRanges] : [],
			filters: state?.filters ? [...state.filters] : [],
			distinct: state?.distinct ?? false,
			orderByKeyPath: state?.orderByKeyPath,
			reverse: state?.reverse ?? false
		};
	}

	/** Internal accessor: the main range query for or() extraction. */
	toRangeQuery(): IDBValidKey | IDBKeyRange | undefined {
		return this.state.query;
	}

	/** Internal: whether pipeline ops beyond a plain range are set. */
	hasPipelineOps(): boolean {
		const s = this.state;
		return (
			s.anyOf !== undefined ||
			s.orRanges.length > 0 ||
			s.filters.length > 0 ||
			s.distinct ||
			s.orderByKeyPath !== undefined ||
			s.reverse
		);
	}

	private get hasPipeline(): boolean {
		return this.hasPipelineOps();
	}

	equals(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone({ query: IDBKeyRange.only(value), anyOf: undefined, orRanges: [] });
	}

	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen: boolean = false,
		upperOpen: boolean = false
	): IQueryBuilder<T> {
		return this.clone({
			query: IDBKeyRange.bound(lower, upper, lowerOpen, upperOpen),
			anyOf: undefined,
			orRanges: []
		});
	}

	above(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone({
			query: IDBKeyRange.lowerBound(value, true),
			anyOf: undefined,
			orRanges: []
		});
	}

	aboveOrEqual(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone({
			query: IDBKeyRange.lowerBound(value),
			anyOf: undefined,
			orRanges: []
		});
	}

	below(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone({
			query: IDBKeyRange.upperBound(value, true),
			anyOf: undefined,
			orRanges: []
		});
	}

	belowOrEqual(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone({
			query: IDBKeyRange.upperBound(value),
			anyOf: undefined,
			orRanges: []
		});
	}

	anyOf(values: IDBValidKey[]): IQueryBuilder<T> {
		// Range methods clear anyOf and vice versa; anyOf replaces the range.
		return this.clone({ query: undefined, anyOf: [...values], orRanges: [] });
	}

	or(other: IQueryBuilder<T>): IQueryBuilder<T> {
		if (!(other instanceof QueryBuilder)) {
			throw new IDBError(
				'[svelte-idb] or() requires a query builder for the same store and index.'
			);
		}
		if (other.storeName !== this.storeName || other.indexName !== this.indexName) {
			throw new IDBError(
				`[svelte-idb] or() requires a builder for ${this.storeName}.where(${this.indexName}), got ${other.storeName}.where(${other.indexName}).`
			);
		}
		if (other.hasPipelineOps()) {
			throw new IDBError(
				'[svelte-idb] or() cannot union a builder carrying pipeline ops (anyOf/filter/distinct/orderBy/reverse).'
			);
		}
		return this.clone({ orRanges: [...this.state.orRanges, other.toRangeQuery()] });
	}

	filter(predicate: (value: T) => boolean): IQueryBuilder<T> {
		return this.clone({ filters: [...this.state.filters, predicate] });
	}

	distinct(): IQueryBuilder<T> {
		return this.clone({ distinct: true });
	}

	orderBy(keyPath: string): IQueryBuilder<T> {
		return this.clone({ orderByKeyPath: keyPath });
	}

	reverse(): IQueryBuilder<T> {
		return this.clone({ reverse: true });
	}

	limit(n: number): IQueryBuilder<T> {
		validateCount('limit', n);
		return this.clone({ limit: n });
	}

	offset(n: number): IQueryBuilder<T> {
		validateCount('offset', n);
		return this.clone({ offset: n });
	}

	async toArray(): Promise<T[]> {
		try {
			const db = await this.dbPromise;
			if (!this.hasPipeline) {
				if (this.state.limit === undefined && this.state.offset === undefined) {
					const rows = await this.request<unknown[]>(db, (index) => index.getAll(this.state.query));
					return rows.map((row) => reviveEntity<T>(row, this.entityClass));
				}
				return await this.cursorResults(db, this.state.limit, this.state.offset ?? 0);
			}
			return await this.pipelineResults(db, {
				applyOrder: true,
				applySlice: true
			});
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).toArray`);
		}
	}

	async first(): Promise<T | undefined> {
		try {
			const db = await this.dbPromise;
			if (this.hasPipeline) {
				// Pipeline slice (offset applied) then [0]; limit is ignored.
				const results = await this.pipelineResults(db, {
					applyOrder: true,
					applySlice: true,
					ignoreLimit: true
				});
				return results[0];
			}

			if (!this.state.offset) {
				if (this.state.query) {
					const row = await this.request<unknown>(db, (index) => index.get(this.state.query!));
					return row === undefined ? undefined : reviveEntity<T>(row, this.entityClass);
				}

				return await this.request<T | undefined>(
					db,
					(index) => index.openCursor(),
					(result) => {
						const cursor = result as IDBCursorWithValue | null;
						return cursor?.value === undefined
							? undefined
							: reviveEntity<T>(cursor.value, this.entityClass);
					}
				);
			}

			// Cursor walk skips offset; limit is ignored by first().
			const results = await this.cursorResults(db, 1, this.state.offset);
			return results[0];
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).first`);
		}
	}

	async count(): Promise<number> {
		try {
			const db = await this.dbPromise;
			const s = this.state;
			const needsPipeline =
				s.anyOf !== undefined || s.orRanges.length > 0 || s.filters.length > 0 || s.distinct;
			if (needsPipeline) {
				// Post-filter/distinct count; limit/offset/orderBy ignored.
				const results = await this.pipelineResults(db, {
					applyOrder: false,
					applySlice: false
				});
				return results.length;
			}
			return await this.request<number>(db, (index) => index.count(this.state.query));
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).count`);
		}
	}

	private clone(patch: Partial<QueryState<T>>): QueryBuilder<T> {
		return new QueryBuilder<T>(
			this.storeName,
			this.indexName,
			this.dbPromise,
			patch.query !== undefined || 'query' in patch ? patch.query : this.state.query,
			patch.limit ?? this.state.limit,
			patch.offset ?? this.state.offset,
			this.boundTx,
			this.entityClass,
			{
				anyOf: 'anyOf' in patch ? patch.anyOf : this.state.anyOf,
				orRanges: patch.orRanges ?? this.state.orRanges,
				filters: patch.filters ?? this.state.filters,
				distinct: patch.distinct ?? this.state.distinct,
				orderByKeyPath: patch.orderByKeyPath ?? this.state.orderByKeyPath,
				reverse: patch.reverse ?? this.state.reverse
			}
		);
	}

	/** Fetch every range, merge dedupe by PK (sorted by IDB key), then pipeline ops. */
	private async pipelineResults(
		db: IDBDatabase,
		options: { applyOrder: boolean; applySlice: boolean; ignoreLimit?: boolean }
	): Promise<T[]> {
		// anyOf replaces the main range (range methods clear anyOf and vice versa).
		const ranges: Array<IDBValidKey | IDBKeyRange | undefined> =
			this.state.anyOf !== undefined ? [] : [this.state.query];
		if (this.state.anyOf) {
			for (const value of this.state.anyOf) ranges.push(IDBKeyRange.only(value));
		}
		ranges.push(...this.state.orRanges);

		const collected: PipelineEntry<unknown>[] = [];
		for (const range of ranges) {
			const entries = await this.cursorEntries(db, range);
			collected.push(...entries);
		}

		// Dedupe by primary key, sorted by IDB key order.
		const deduped: PipelineEntry<unknown>[] = [];
		for (const entry of collected) {
			if (!deduped.some((existing) => compareKeys(existing.primaryKey, entry.primaryKey) === 0)) {
				deduped.push(entry);
			}
		}
		deduped.sort((a, b) => compareKeys(a.primaryKey, b.primaryKey));

		// Map entities before filter/orderBy so they operate on mapped values.
		let rows: PipelineEntry<T>[] = deduped.map((entry) => ({
			value: reviveEntity<T>(entry.value, this.entityClass),
			primaryKey: entry.primaryKey,
			indexKey: entry.indexKey
		}));

		for (const predicate of this.state.filters) {
			rows = rows.filter((row) => predicate(row.value));
		}

		if (this.state.distinct) {
			const seen: PipelineEntry<T>[] = [];
			const distinctRows: PipelineEntry<T>[] = [];
			for (const row of rows) {
				if (!seen.some((existing) => compareKeys(existing.indexKey, row.indexKey) === 0)) {
					seen.push(row);
					distinctRows.push(row);
				}
			}
			rows = distinctRows;
		}

		if (options.applyOrder) {
			if (this.state.orderByKeyPath !== undefined) {
				const keyPath = this.state.orderByKeyPath;
				rows = rows
					.map((row, index) => ({ row, index }))
					.sort((a, b) => {
						const cmp = compareOrderValues(
							valueAtPath(a.row.value, keyPath),
							valueAtPath(b.row.value, keyPath)
						);
						return cmp !== 0 ? cmp : a.index - b.index;
					})
					.map(({ row }) => row);
			}
			if (this.state.reverse) rows = [...rows].reverse();
		}

		let values = rows.map((row) => row.value);
		if (options.applySlice) {
			const start = this.state.offset ?? 0;
			values = values.slice(
				start,
				options.ignoreLimit || this.state.limit === undefined ? undefined : start + this.state.limit
			);
		}
		return values;
	}

	private cursorEntries(
		db: IDBDatabase,
		query?: IDBValidKey | IDBKeyRange
	): Promise<PipelineEntry<unknown>[]> {
		return new Promise<PipelineEntry<unknown>[]>((resolve, reject) => {
			const entries: PipelineEntry<unknown>[] = [];
			const tx = this.boundTx ?? db.transaction(this.storeName, 'readonly');
			const store = tx.objectStore(this.storeName);
			let request: IDBRequest;
			try {
				request = store.index(this.indexName).openCursor(query);
			} catch (error) {
				reject(error);
				return;
			}
			request.onsuccess = () => {
				const cursor = request.result as IDBCursorWithValue | null;
				if (!cursor) {
					resolve(entries);
					return;
				}
				entries.push({
					value: cursor.value,
					primaryKey: cursor.primaryKey,
					indexKey: cursor.key as IDBValidKey
				});
				cursor.continue();
			};
			request.onerror = () => reject(request.error);
			if (!this.boundTx) tx.onerror = () => reject(tx.error);
		});
	}

	/** Walks the index in key order, skipping offset rows and collecting up to limit. */
	private cursorResults(db: IDBDatabase, limit?: number, offset: number = 0): Promise<T[]> {
		return new Promise<T[]>((resolve, reject) => {
			const results: T[] = [];
			let skipped = 0;
			const tx = this.boundTx ?? db.transaction(this.storeName, 'readonly');
			const store = tx.objectStore(this.storeName);
			const request = store.index(this.indexName).openCursor(this.state.query);

			request.onsuccess = () => {
				const cursor = request.result as IDBCursorWithValue | null;
				if (!cursor) {
					resolve(results);
					return;
				}

				if (skipped < offset) {
					skipped += 1;
					cursor.continue();
					return;
				}

				if (limit !== undefined && results.length >= limit) {
					resolve(results);
					return;
				}

				results.push(reviveEntity<T>(cursor.value, this.entityClass));
				cursor.continue();
			};
			request.onerror = () => reject(request.error);
			if (!this.boundTx) tx.onerror = () => reject(tx.error);
		});
	}

	private request<R>(
		db: IDBDatabase,
		operation: (index: IDBIndex) => IDBRequest,
		transform?: (result: unknown) => R
	): Promise<R> {
		return new Promise<R>((resolve, reject) => {
			const tx = this.boundTx ?? db.transaction(this.storeName, 'readonly');
			const store = tx.objectStore(this.storeName);
			const index = store.index(this.indexName);
			let request: IDBRequest;
			try {
				request = operation(index);
			} catch (error) {
				reject(error);
				return;
			}

			request.onsuccess = () => {
				const result = transform ? transform(request.result) : (request.result as R);
				resolve(result);
			};
			request.onerror = () => reject(request.error);
			if (!this.boundTx) tx.onerror = () => reject(tx.error);
		});
	}
}

/** Shared limit/offset validation. @public */
export function validateCount(method: 'limit' | 'offset', n: number): void {
	if (!Number.isInteger(n) || n < 0) {
		throw new RangeError(`[svelte-idb] ${method} requires a non-negative integer, got ${n}`);
	}
}
