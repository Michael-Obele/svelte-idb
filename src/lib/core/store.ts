/**
 * svelte-idb — Store<T>
 *
 * Generic CRUD layer over a single IndexedDB object store.
 * Every mutation notifies the ChangeNotifier for reactive updates,
 * or records the store for a single commit-time notification when
 * bound to a multi-store transaction.
 */

import type { ChangeEvent, IStore, StoreConfig, StoreHooks } from './types.js';
import type { ChangeNotifier } from './change-notifier.js';
import { prepareForInsert } from '../utils/prepare-value.js';
import { wrapIDBError } from './errors.js';
import { QueryBuilder, reviveEntity } from './query-builder.js';

/**
 * Shared state for a caller-managed IDBTransaction.
 * Defers after* hooks until commit so a rollback never reports success.
 */
export class TransactionScope {
	readonly tx: IDBTransaction;
	private touched = new Set<string>();
	private deferredHooks: Array<() => void | Promise<void>> = [];

	constructor(tx: IDBTransaction) {
		this.tx = tx;
	}

	touch(storeName: string): void {
		this.touched.add(storeName);
	}

	defer(callback: () => void | Promise<void>): void {
		this.deferredHooks.push(callback);
	}

	/**
	 * Called on tx.oncomplete; fires queued hooks, collects any hook promises,
	 * and returns the touched stores. Sync failures are logged as before;
	 * async rejections are left for the caller to await (allSettled + log).
	 */
	commit(): { stores: string[]; pending: Promise<unknown>[] } {
		const pending: Promise<unknown>[] = [];
		for (const hook of this.deferredHooks) {
			try {
				const result = hook();
				if (result && typeof (result as Promise<void>).then === 'function') {
					pending.push(result as Promise<unknown>);
				}
			} catch (error) {
				console.error('[svelte-idb] transaction after* hook failed', error);
			}
		}
		this.deferredHooks.length = 0;
		return { stores: [...this.touched], pending };
	}
}

export class Store<T> implements IStore<T> {
	readonly storeName: string;
	private dbPromise: Promise<IDBDatabase>;
	private notifier: ChangeNotifier;
	private config: StoreConfig;
	private debug: boolean;
	private scope?: TransactionScope;

	constructor(
		storeName: string,
		dbPromise: Promise<IDBDatabase>,
		notifier: ChangeNotifier,
		config: StoreConfig,
		debug: boolean = false,
		scope?: TransactionScope
	) {
		this.storeName = storeName;
		this.dbPromise = dbPromise;
		this.notifier = notifier;
		this.config = config;
		this.debug = debug;
		this.scope = scope;
	}

	private log(method: string, ...args: unknown[]): void {
		if (this.debug) {
			console.log(`[svelte-idb] ${this.storeName}.${method}`, ...args);
		}
	}

	// Schema hooks are untyped; Store<T> casts at the call site.
	private hooks(): StoreHooks<T> | undefined {
		return this.config.hooks as StoreHooks<T> | undefined;
	}

	/** Abort the bound tx (if any) so a caught hook failure still rolls back. */
	private abortScope(): void {
		if (!this.scope) return;
		try {
			this.scope.tx.abort();
		} catch {
			// Transaction may already be aborting.
		}
	}

	private async applyBeforeAdd(value: T): Promise<T> {
		const result = await this.hooks()?.beforeAdd?.(value);
		return (result ?? value) as T;
	}

	private async applyBeforePut(value: T): Promise<T> {
		const result = await this.hooks()?.beforePut?.(value);
		return (result ?? value) as T;
	}

	private async applyBeforeDelete(key: IDBValidKey): Promise<void> {
		await this.hooks()?.beforeDelete?.(key);
	}

	private revive<R>(value: R): R {
		return reviveEntity<R>(value, this.config.entityClass);
	}

	private reviveAll(values: unknown[]): unknown[] {
		if (!this.config.entityClass) return values;
		return values.map((value) => this.revive(value));
	}

	private notifyMutation(event: ChangeEvent): void {
		if (this.scope) this.scope.touch(this.storeName);
		else this.notifier.notify(this.storeName, event);
	}

	/**
	 * Insert a new record. Fails if the key already exists.
	 */
	async add(value: T): Promise<IDBValidKey> {
		this.log('add', value);
		try {
			const hooks = this.hooks();
			let effective: T;
			try {
				effective = await this.applyBeforeAdd(value);
			} catch (error) {
				this.abortScope();
				throw error;
			}
			const db = await this.dbPromise;
			const prepared = prepareForInsert(
				effective,
				this.config.keyPath,
				this.config.autoIncrement ?? false
			);

			const key = await this.request<IDBValidKey>(
				db,
				'readwrite',
				(store) => store.add(prepared as unknown as Record<string, unknown>),
				(result) => hooks?.afterAdd?.(result as IDBValidKey, effective)
			);

			this.notifyMutation({ type: 'add', key });
			this.log('add → key', key);
			return key;
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.add`);
		}
	}

	/**
	 * Insert or update a record (upsert).
	 */
	async put(value: T): Promise<IDBValidKey> {
		this.log('put', value);
		try {
			const hooks = this.hooks();
			let effective: T;
			try {
				effective = await this.applyBeforePut(value);
			} catch (error) {
				this.abortScope();
				throw error;
			}
			const db = await this.dbPromise;
			const prepared = prepareForInsert(
				effective,
				this.config.keyPath,
				this.config.autoIncrement ?? false
			);

			const key = await this.request<IDBValidKey>(
				db,
				'readwrite',
				(store) => store.put(prepared as unknown as Record<string, unknown>),
				(result) => hooks?.afterPut?.(result as IDBValidKey, effective)
			);

			this.notifyMutation({ type: 'put', key });
			this.log('put → key', key);
			return key;
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.put`);
		}
	}

	/**
	 * Insert multiple records in one atomic readwrite transaction.
	 */
	async addMany(values: T[]): Promise<IDBValidKey[]> {
		this.log('addMany', values);
		if (values.length === 0) return [];

		const hooks = this.hooks();
		const keys = new Array<IDBValidKey>(values.length);

		// Resolve ALL before* hooks before opening the tx / issuing requests.
		const preparedList: Array<{ effective: T; prepared: unknown }> = [];
		try {
			for (const value of values) {
				const effective = await this.applyBeforeAdd(value);
				preparedList.push({
					effective,
					prepared: prepareForInsert(
						effective,
						this.config.keyPath,
						this.config.autoIncrement ?? false
					)
				});
			}
		} catch (error) {
			this.abortScope();
			throw wrapIDBError(error, `${this.storeName}.addMany`);
		}

		await this.bulkTransaction(
			'addMany',
			values.length,
			(store, onRequestError, onRequestSuccess, deferHook) => {
				preparedList.forEach(({ effective, prepared }, index) => {
					const request = store.add(prepared as unknown as Record<string, unknown>);
					request.onsuccess = () => {
						const key = request.result;
						keys[index] = key;
						deferHook(() => hooks?.afterAdd?.(key, effective));
						onRequestSuccess();
					};
					request.onerror = () => onRequestError(request.error);
				});
			}
		);

		this.log('addMany → keys', keys);
		return keys;
	}

	/**
	 * Upsert multiple records in one atomic readwrite transaction.
	 */
	async putMany(values: T[]): Promise<IDBValidKey[]> {
		this.log('putMany', values);
		if (values.length === 0) return [];

		const hooks = this.hooks();
		const keys = new Array<IDBValidKey>(values.length);

		// Resolve ALL before* hooks before opening the tx / issuing requests.
		const preparedList: Array<{ effective: T; prepared: unknown }> = [];
		try {
			for (const value of values) {
				const effective = await this.applyBeforePut(value);
				preparedList.push({
					effective,
					prepared: prepareForInsert(
						effective,
						this.config.keyPath,
						this.config.autoIncrement ?? false
					)
				});
			}
		} catch (error) {
			this.abortScope();
			throw wrapIDBError(error, `${this.storeName}.putMany`);
		}

		await this.bulkTransaction(
			'putMany',
			values.length,
			(store, onRequestError, onRequestSuccess, deferHook) => {
				preparedList.forEach(({ effective, prepared }, index) => {
					const request = store.put(prepared as unknown as Record<string, unknown>);
					request.onsuccess = () => {
						const key = request.result;
						keys[index] = key;
						deferHook(() => hooks?.afterPut?.(key, effective));
						onRequestSuccess();
					};
					request.onerror = () => onRequestError(request.error);
				});
			}
		);

		this.log('putMany → keys', keys);
		return keys;
	}

	/**
	 * Retrieve a single record by primary key.
	 */
	async get(key: IDBValidKey): Promise<T | undefined> {
		this.log('get', key);
		try {
			const db = await this.dbPromise;
			const row = await this.request<unknown>(db, 'readonly', (store) => store.get(key));
			return row === undefined ? undefined : (this.revive(row) as T);
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.get`);
		}
	}

	/**
	 * Retrieve all records in the store.
	 */
	async getAll(): Promise<T[]> {
		this.log('getAll');
		try {
			const db = await this.dbPromise;
			const rows = await this.request<unknown[]>(db, 'readonly', (store) => store.getAll());
			return this.reviveAll(rows) as T[];
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.getAll`);
		}
	}

	/**
	 * Query records via a secondary index.
	 */
	async getAllFromIndex(
		indexName: string,
		query?: IDBValidKey | IDBKeyRange,
		count?: number
	): Promise<T[]> {
		this.log('getAllFromIndex', indexName, query, count);
		try {
			const db = await this.dbPromise;
			const rows = await this.request<unknown[]>(db, 'readonly', (store) => {
				const index = store.index(indexName);
				return index.getAll(query, count);
			});
			return this.reviveAll(rows) as T[];
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.getAllFromIndex`);
		}
	}

	where(indexName: string): QueryBuilder<T> {
		this.log('where', indexName);
		return new QueryBuilder<T>(
			this.storeName,
			indexName,
			this.dbPromise,
			undefined,
			undefined,
			undefined,
			this.scope?.tx,
			this.config.entityClass
		);
	}

	/**
	 * Remove a record by primary key.
	 */
	async delete(key: IDBValidKey): Promise<void> {
		this.log('delete', key);
		try {
			const hooks = this.hooks();
			try {
				await this.applyBeforeDelete(key);
			} catch (error) {
				this.abortScope();
				throw error;
			}
			const db = await this.dbPromise;
			await this.request<undefined>(
				db,
				'readwrite',
				(store) => store.delete(key),
				() => hooks?.afterDelete?.(key)
			);
			this.notifyMutation({ type: 'delete', key });
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.delete`);
		}
	}

	/**
	 * Delete multiple records in one atomic readwrite transaction.
	 */
	async deleteMany(keys: IDBValidKey[]): Promise<void> {
		this.log('deleteMany', keys);
		if (keys.length === 0) return;

		const hooks = this.hooks();

		// Resolve ALL before* hooks before opening the tx / issuing requests.
		try {
			for (const key of keys) await this.applyBeforeDelete(key);
		} catch (error) {
			this.abortScope();
			throw wrapIDBError(error, `${this.storeName}.deleteMany`);
		}

		await this.bulkTransaction(
			'deleteMany',
			keys.length,
			(store, onRequestError, onRequestSuccess, deferHook) => {
				keys.forEach((key) => {
					const request = store.delete(key);
					request.onsuccess = () => {
						deferHook(() => hooks?.afterDelete?.(key));
						onRequestSuccess();
					};
					request.onerror = () => onRequestError(request.error);
				});
			}
		);
	}

	/**
	 * Remove all records from the store.
	 */
	async clear(): Promise<void> {
		this.log('clear');
		try {
			const db = await this.dbPromise;
			await this.request<undefined>(db, 'readwrite', (store) => store.clear());
			this.notifyMutation({ type: 'clear' });
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.clear`);
		}
	}

	/**
	 * Count records in the store.
	 */
	async count(): Promise<number> {
		this.log('count');
		try {
			const db = await this.dbPromise;
			return await this.request<number>(db, 'readonly', (store) => store.count());
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.count`);
		}
	}

	/**
	 * Runs a single-transaction batch; unbound calls resolve on tx.oncomplete so any
	 * request error rolls back the entire batch. Bound calls share the owner's tx.
	 */
	private async bulkTransaction(
		method: string,
		count: number,
		work: (
			store: IDBObjectStore,
			onRequestError: (error: unknown) => void,
			onRequestSuccess: () => void,
			deferHook: (callback: () => void | Promise<void>) => void
		) => void
	): Promise<void> {
		try {
			const db = await this.dbPromise;
			if (this.scope) {
				const scope = this.scope;
				await new Promise<void>((resolve, reject) => {
					let succeeded = 0;
					let failed = false;
					const onRequestError = (error: unknown) => {
						if (failed) return;
						failed = true;
						try {
							scope.tx.abort();
						} catch {
							// Transaction may already be aborting.
						}
						reject(error);
					};
					const onRequestSuccess = () => {
						succeeded += 1;
						if (succeeded === count) resolve();
					};
					try {
						work(
							scope.tx.objectStore(this.storeName),
							onRequestError,
							onRequestSuccess,
							(callback) => scope.defer(callback)
						);
					} catch (error) {
						onRequestError(error);
					}
				});
				this.notifyMutation({ type: 'batch' });
				return;
			}

			await new Promise<void>((resolve, reject) => {
				let tx: IDBTransaction;
				try {
					tx = db.transaction(this.storeName, 'readwrite');
				} catch (error) {
					reject(error);
					return;
				}

				let settled = false;
				const fail = (error: unknown) => {
					if (settled) return;
					settled = true;
					reject(error);
				};
				const onRequestError = (error: unknown) => {
					try {
						tx.abort();
					} catch {
						// Transaction may already be aborting.
					}
					fail(error);
				};

				// Unbound bulk after* hooks wait for commit; an abort drops them.
				const deferredHooks: Array<() => void | Promise<void>> = [];
				tx.oncomplete = async () => {
					if (settled) return;
					settled = true;
					const pending: Promise<unknown>[] = [];
					for (const hook of deferredHooks) {
						try {
							const result = hook();
							if (result && typeof result.then === 'function') pending.push(result);
						} catch (error) {
							console.error('[svelte-idb] transaction after* hook failed', error);
						}
					}
					const settledHooks = await Promise.allSettled(pending);
					for (const outcome of settledHooks) {
						if (outcome.status === 'rejected') {
							console.error('[svelte-idb] transaction after* hook failed', outcome.reason);
						}
					}
					resolve();
				};
				tx.onerror = () => fail(tx.error);
				tx.onabort = () => fail(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));

				try {
					work(
						tx.objectStore(this.storeName),
						onRequestError,
						() => {},
						(callback) => deferredHooks.push(callback)
					);
				} catch (error) {
					// A throwing before* hook aborts before any queued write commits.
					onRequestError(error);
				}
			});

			this.notifyMutation({ type: 'batch' });
		} catch (error) {
			throw wrapIDBError(error, `${this.storeName}.${method}`);
		}
	}

	/**
	 * Low-level helper: perform an operation, return a promise.
	 * Bound stores share the outer transaction and resolve on request success.
	 * Unbound: an async afterHook is awaited in onsuccess — rejection aborts
	 * the tx and rejects, fulfilment resolves. A hook awaiting a macrotask may
	 * settle after the tx commits, in which case abort cannot roll back.
	 */
	private request<R>(
		db: IDBDatabase,
		mode: IDBTransactionMode,
		operation: (store: IDBObjectStore) => IDBRequest,
		afterHook?: (result: R) => void | Promise<void>
	): Promise<R> {
		return new Promise<R>((resolve, reject) => {
			const tx = this.scope ? this.scope.tx : db.transaction(this.storeName, mode);
			const store = tx.objectStore(this.storeName);
			let request: IDBRequest;
			try {
				request = operation(store);
			} catch (error) {
				reject(error);
				return;
			}

			request.onsuccess = () => {
				const result = request.result as R;
				if (afterHook) {
					if (this.scope) this.scope.defer(() => afterHook(result));
					else {
						let hookResult: void | Promise<void>;
						try {
							hookResult = afterHook(result);
						} catch (error) {
							// A throwing after* hook must not let the write commit.
							try {
								tx.abort();
							} catch {
								// Transaction may already be aborting.
							}
							reject(error);
							return;
						}
						if (hookResult && typeof hookResult.then === 'function') {
							hookResult.then(
								() => resolve(result),
								(error: unknown) => {
									try {
										tx.abort();
									} catch {
										// Tx may already have committed (async macrotask hook).
									}
									reject(error);
								}
							);
							return;
						}
					}
				}
				resolve(result);
			};
			request.onerror = () => reject(request.error);
			if (!this.scope) tx.onerror = () => reject(tx.error);
		});
	}
}
