/**
 * svelte-idb — createDB() Factory
 *
 * The primary entry point for the library.
 * Opens an IndexedDB connection, applies schema, creates typed Store instances.
 */

import type {
	DBSchema,
	Database,
	DatabaseConfig,
	ExportedDatabase,
	IQueryBuilder,
	IStore,
	ImportOptions,
	TransactionStores
} from './types.js';
import { Store, TransactionScope } from './store.js';
import { ChangeNotifier } from './change-notifier.js';
import { applySchema } from './schema-manager.js';
import { isBrowser, hasWindow, handleSSR } from '../utils/ssr.js';
import { IDBError, IDBNotFoundError, wrapIDBError } from './errors.js';
import { validateCount } from './query-builder.js';

const RESERVED_STORE_NAMES = new Set([
	'transaction',
	'export',
	'import',
	'close',
	'getRawDB',
	'liveQuery',
	'__notifier',
	'__proto__',
	'constructor',
	'prototype'
]);

function validateStoreNames(config: DatabaseConfig<DBSchema>): void {
	for (const name of Object.keys(config.stores)) {
		if (RESERVED_STORE_NAMES.has(name)) {
			throw new IDBError(
				`[svelte-idb] Store name "${name}" is reserved by the database API and cannot be used.`
			);
		}
	}
}

/**
 * Creates a typed IndexedDB database instance.
 *
 * @example
 * ```ts
 * const db = createDB({
 *   name: 'my-app',
 *   version: 1,
 *   stores: {
 *     users: { keyPath: 'id', autoIncrement: true }
 *   }
 * });
 *
 * await db.users.add({ name: 'Alice' });
 * ```
 */
export function createDB<TSchema extends DBSchema>(
	config: DatabaseConfig<TSchema>
): Database<TSchema> {
	validateStoreNames(config);
	const notifier = new ChangeNotifier();
	const debug = config.debug ?? false;

	// SSR: return a proxy that safely no-ops
	if (!isBrowser()) {
		// A window without IndexedDB is a browser lacking IDB, not a server.
		if (hasWindow()) {
			throw new IDBError(
				'[svelte-idb] IndexedDB is not available in this browser (window exists but indexedDB is missing).'
			);
		}
		return createSSRDatabase<TSchema>(config, notifier);
	}

	if (config.crossTab !== false) {
		notifier.enableCrossTab(`svelte-idb:${config.name}`);
	}

	// Browser: open real connection
	const dbPromise = openDatabase(config, notifier);
	return createBrowserDatabase<TSchema>(config, dbPromise, notifier, debug);
}

// ─── Browser Database ─────────────────────────────────────────

function openDatabase<TSchema extends DBSchema>(
	config: DatabaseConfig<TSchema>,
	changeNotifier: ChangeNotifier
): Promise<IDBDatabase> {
	return new Promise<IDBDatabase>((resolve, reject) => {
		let request: IDBOpenDBRequest;

		try {
			request = indexedDB.open(config.name, config.version);
		} catch (error) {
			reject(wrapIDBError(error, 'openDatabase'));
			return;
		}

		request.onupgradeneeded = (event) => {
			const db = request.result;
			const tx = request.transaction!;

			// Apply declarative schema
			applySchema(db, tx, config);

			// Call custom migration if provided
			if (config.onUpgrade) {
				config.onUpgrade(db, event.oldVersion, event.newVersion ?? config.version, tx);
			}
		};

		request.onsuccess = () => {
			const db = request.result;

			// Handle blocked event (another tab needs upgrade)
			db.onversionchange = () => {
				changeNotifier.disableCrossTab();
				db.close();
			};

			resolve(db);
		};

		request.onerror = () => reject(wrapIDBError(request.error, 'openDatabase'));

		request.onblocked = () => {
			if (config.onBlocked) {
				config.onBlocked();
			}
		};
	});
}

function createBrowserDatabase<TSchema extends DBSchema>(
	config: DatabaseConfig<TSchema>,
	dbPromise: Promise<IDBDatabase>,
	notifier: ChangeNotifier,
	debug: boolean
): Database<TSchema> {
	const stores: Record<string, Store<unknown>> = {};

	for (const [name, storeConfig] of Object.entries(config.stores)) {
		stores[name] = new Store(name, dbPromise, notifier, storeConfig, debug);
	}

	/**
	 * Run a multi-store transaction. Keep awaits inside the callback IDB-only:
	 * a non-IDB await lets the transaction auto-commit early, after which a
	 * throwing callback cannot roll back the writes that already persisted.
	 */
	async function transaction<K extends Extract<keyof TSchema, string>, R>(
		mode: IDBTransactionMode,
		storeNames: K | K[],
		callback: (tx: TransactionStores<TSchema, K>) => R | Promise<R>
	): Promise<R> {
		try {
			const names = (typeof storeNames === 'string' ? [storeNames] : storeNames) as string[];
			if (names.length === 0) {
				throw new IDBError('[svelte-idb] transaction requires at least one store name.');
			}
			const db = await dbPromise;

			for (const name of names) {
				if (!Object.prototype.hasOwnProperty.call(config.stores, name)) {
					throw new IDBNotFoundError(name);
				}
			}

			let tx: IDBTransaction;
			try {
				tx = db.transaction(names, mode);
			} catch (error) {
				throw wrapIDBError(error, 'transaction');
			}

			const scope = new TransactionScope(tx);
			let touchedStores: string[] = [];
			let txCompleted = false;
			const completion = new Promise<void>((resolve, reject) => {
				tx.oncomplete = () => {
					txCompleted = true;
					touchedStores = scope.commit();
					resolve();
				};
				tx.onerror = () => reject(tx.error);
				tx.onabort = () =>
					reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
			});
			// The callback may reject before completion is awaited.
			completion.catch(() => {});

			const txStores: Record<string, Store<unknown>> = {};
			for (const name of names) {
				txStores[name] = new Store(
					name,
					dbPromise,
					notifier,
					config.stores[name as Extract<keyof TSchema, string>],
					debug,
					scope
				);
			}

			let result: R;
			try {
				result = await callback(txStores as unknown as TransactionStores<TSchema, K>);
			} catch (error) {
				if (txCompleted) {
					// Writes already persisted; still fire commit notifications.
					for (const name of touchedStores) {
						notifier.notify(name, { type: 'batch' });
					}
					const message = error instanceof Error ? error.message : String(error);
					throw new IDBError(
						`[transaction] Transaction had already committed before the callback failed: ${message}`
					);
				}
				try {
					tx.abort();
				} catch {
					// Transaction may already be aborting or aborted.
				}
				throw wrapIDBError(error, 'transaction');
			}

			await completion;

			for (const name of touchedStores) {
				notifier.notify(name, { type: 'batch' });
			}
			return result;
		} catch (error) {
			throw wrapIDBError(error, 'transaction');
		}
	}

	async function exportData(): Promise<ExportedDatabase> {
		try {
			const result: ExportedDatabase = {};
			for (const name of Object.keys(config.stores)) {
				result[name] = await stores[name].getAll();
			}
			return result;
		} catch (error) {
			throw wrapIDBError(error, 'export');
		}
	}

	/**
	 * Import records one store at a time; each store uses its own transaction,
	 * so an import is not atomic across stores.
	 */
	async function importData(data: ExportedDatabase, options: ImportOptions = {}): Promise<void> {
		try {
			const merge = options.merge ?? true;
			for (const [name, rows] of Object.entries(data)) {
				// Only own schema stores; '__proto__'/'constructor' payloads are ignored.
				if (!Object.prototype.hasOwnProperty.call(config.stores, name)) continue;
				if (!Array.isArray(rows)) continue;
				const store = stores[name];
				if (!store) continue;

				if (!merge) {
					// Clear+put in one transaction so a failure leaves the store untouched.
					await transaction(
						'readwrite',
						name as Extract<keyof TSchema, string>,
						async (txStores) => {
							const txStore = (
								txStores as unknown as Record<string, IStore<Record<string, unknown>>>
							)[name];
							await txStore.clear();
							if (rows.length > 0) {
								await txStore.putMany(rows as Record<string, unknown>[]);
							}
						}
					);
				} else if (rows.length > 0) {
					await store.putMany(rows as Record<string, unknown>[]);
				}
			}
		} catch (error) {
			throw wrapIDBError(error, 'import');
		}
	}

	const database = {
		getRawDB: () => dbPromise,
		close: async () => {
			notifier.disableCrossTab();
			const db = await dbPromise;
			db.close();
		},
		transaction,
		export: exportData,
		import: importData,
		// Expose the notifier for the reactive layer
		__notifier: notifier
	};

	// Merge stores onto the database object
	return Object.assign(database, stores) as unknown as Database<TSchema>;
}

// ─── SSR Database ─────────────────────────────────────────────

function createSSRDatabase<TSchema extends DBSchema>(
	config: DatabaseConfig<TSchema>,
	_notifier: ChangeNotifier
): Database<TSchema> {
	const createSSRQueryBuilder = <T>(storeName: string): IQueryBuilder<T> => {
		const builder: IQueryBuilder<T> = {
			equals: () => builder,
			between: () => builder,
			above: () => builder,
			aboveOrEqual: () => builder,
			below: () => builder,
			belowOrEqual: () => builder,
			limit: (n: number) => {
				validateCount('limit', n);
				return builder;
			},
			offset: (n: number) => {
				validateCount('offset', n);
				return builder;
			},
			toArray: () => Promise.resolve(handleSSR(config.ssr, `${storeName}.where.toArray`, [])),
			first: () =>
				Promise.resolve(
					handleSSR(config.ssr, `${storeName}.where.first`, undefined as T | undefined)
				),
			count: () => Promise.resolve(handleSSR(config.ssr, `${storeName}.where.count`, 0))
		};

		return builder;
	};

	const ssrStore: IStore<unknown> = {
		storeName: '',
		add: () => Promise.resolve(handleSSR(config.ssr, 'add', 0 as IDBValidKey)),
		put: () => Promise.resolve(handleSSR(config.ssr, 'put', 0 as IDBValidKey)),
		addMany: () => Promise.resolve(handleSSR(config.ssr, 'addMany', [] as IDBValidKey[])),
		putMany: () => Promise.resolve(handleSSR(config.ssr, 'putMany', [] as IDBValidKey[])),
		get: () => Promise.resolve(handleSSR(config.ssr, 'get', undefined)),
		getAll: () => Promise.resolve(handleSSR(config.ssr, 'getAll', [])),
		getAllFromIndex: () => Promise.resolve(handleSSR(config.ssr, 'getAllFromIndex', [])),
		where: (indexName: string) => createSSRQueryBuilder(indexName),
		delete: () => Promise.resolve(handleSSR(config.ssr, 'delete', undefined)),
		deleteMany: () => Promise.resolve(handleSSR(config.ssr, 'deleteMany', undefined)),
		clear: () => Promise.resolve(handleSSR(config.ssr, 'clear', undefined)),
		count: () => Promise.resolve(handleSSR(config.ssr, 'count', 0))
	};

	const stores: Record<string, IStore<unknown>> = {};

	for (const name of Object.keys(config.stores)) {
		stores[name] = {
			...ssrStore,
			storeName: name,
			where: (indexName: string) => createSSRQueryBuilder(`${name}.where(${indexName})`)
		};
	}

	const database = {
		getRawDB: (): Promise<IDBDatabase> => {
			handleSSR(config.ssr, 'getRawDB', undefined);
			return Promise.reject(
				new IDBError('[svelte-idb] getRawDB() is not available on the server (SSR).')
			);
		},
		close: () => Promise.resolve(),
		transaction: async <K extends Extract<keyof TSchema, string>, R>(
			_mode: IDBTransactionMode,
			storeNames: K | K[],
			callback: (tx: TransactionStores<TSchema, K>) => R | Promise<R>
		): Promise<R> => {
			handleSSR(config.ssr, 'transaction', undefined);
			const names = (typeof storeNames === 'string' ? [storeNames] : storeNames) as string[];
			if (names.length === 0) {
				throw new IDBError('[svelte-idb] transaction requires at least one store name.');
			}
			const txStores: Record<string, IStore<unknown>> = {};
			for (const name of names) {
				if (!Object.prototype.hasOwnProperty.call(stores, name)) {
					throw new IDBNotFoundError(name);
				}
				txStores[name] = stores[name];
			}
			return await callback(txStores as unknown as TransactionStores<TSchema, K>);
		},
		export: async (): Promise<ExportedDatabase> =>
			handleSSR(config.ssr, 'export', {} as ExportedDatabase),
		import: async (_data: ExportedDatabase, _options?: ImportOptions): Promise<void> => {
			handleSSR(config.ssr, 'import', undefined);
		},
		__notifier: _notifier
	};

	return Object.assign(database, stores) as unknown as Database<TSchema>;
}
