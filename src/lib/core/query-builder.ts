import type { IQueryBuilder } from './types.js';

import { wrapIDBError } from './errors.js';

/** @public */
export class QueryBuilder<T> implements IQueryBuilder<T> {
	private storeName: string;
	private indexName: string;
	private dbPromise: Promise<IDBDatabase>;
	private boundTx?: IDBTransaction;
	private query?: IDBValidKey | IDBKeyRange;
	private _limit?: number;
	private _offset?: number;

	constructor(
		storeName: string,
		indexName: string,
		dbPromise: Promise<IDBDatabase>,
		query?: IDBValidKey | IDBKeyRange,
		limit?: number,
		offset?: number,
		boundTx?: IDBTransaction
	) {
		this.storeName = storeName;
		this.indexName = indexName;
		this.dbPromise = dbPromise;
		this.query = query;
		this._limit = limit;
		this._offset = offset;
		this.boundTx = boundTx;
	}

	equals(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.only(value));
	}

	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen: boolean = false,
		upperOpen: boolean = false
	): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.bound(lower, upper, lowerOpen, upperOpen));
	}

	above(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.lowerBound(value, true));
	}

	aboveOrEqual(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.lowerBound(value));
	}

	below(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.upperBound(value, true));
	}

	belowOrEqual(value: IDBValidKey): IQueryBuilder<T> {
		return this.clone(IDBKeyRange.upperBound(value));
	}

	limit(n: number): IQueryBuilder<T> {
		validateCount('limit', n);
		return this.clone(this.query, n, this._offset);
	}

	offset(n: number): IQueryBuilder<T> {
		validateCount('offset', n);
		return this.clone(this.query, this._limit, n);
	}

	async toArray(): Promise<T[]> {
		try {
			const db = await this.dbPromise;
			if (this._limit === undefined && this._offset === undefined) {
				return await this.request<T[]>(db, (index) => index.getAll(this.query));
			}

			return await this.cursorResults(db, this._limit, this._offset ?? 0);
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).toArray`);
		}
	}

	async first(): Promise<T | undefined> {
		try {
			const db = await this.dbPromise;

			if (!this._offset) {
				if (this.query) {
					return await this.request<T | undefined>(db, (index) => index.get(this.query!));
				}

				return await this.request<T | undefined>(
					db,
					(index) => index.openCursor(),
					(result) => {
						const cursor = result as IDBCursorWithValue | null;
						return cursor?.value as T | undefined;
					}
				);
			}

			// Cursor walk skips offset; limit is ignored by first().
			const results = await this.cursorResults(db, 1, this._offset);
			return results[0];
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).first`);
		}
	}

	async count(): Promise<number> {
		try {
			const db = await this.dbPromise;
			// count() reflects all matching rows; limit/offset are ignored.
			return await this.request<number>(db, (index) => index.count(this.query));
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.where(${this.indexName}).count`);
		}
	}

	private clone(
		query?: IDBValidKey | IDBKeyRange,
		limit?: number,
		offset?: number
	): QueryBuilder<T> {
		return new QueryBuilder<T>(
			this.storeName,
			this.indexName,
			this.dbPromise,
			query,
			limit ?? this._limit,
			offset ?? this._offset,
			this.boundTx
		);
	}

	/** Walks the index in key order, skipping offset rows and collecting up to limit. */
	private cursorResults(db: IDBDatabase, limit?: number, offset: number = 0): Promise<T[]> {
		return new Promise<T[]>((resolve, reject) => {
			const results: T[] = [];
			let skipped = 0;
			const tx = this.boundTx ?? db.transaction(this.storeName, 'readonly');
			const store = tx.objectStore(this.storeName);
			const request = store.index(this.indexName).openCursor(this.query);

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

				results.push(cursor.value as T);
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
