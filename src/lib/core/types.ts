/**
 * svelte-idb — Core Type Definitions
 *
 * All public and internal types for the library.
 * No runtime code — pure type declarations.
 */

// ─── Schema Definition Types ──────────────────────────────────

/** Configuration for a secondary index on an object store. */
export interface IndexConfig {
	/** Property path(s) to index. */
	keyPath: string | string[];
	/** Enforce unique values. */
	unique?: boolean;
	/** Index arrays of values (multiEntry). */
	multiEntry?: boolean;
}

/**
 * Hooks for intercepting store mutations.
 * before* may return a Promise; after* may return a Promise<void>.
 *
 * Async after-hooks on unbound single ops are awaited in the request's
 * onsuccess: rejection aborts the transaction, fulfilment resolves it.
 * Caveat: an after-hook that awaits a macrotask (e.g. setTimeout) may not
 * roll back — the transaction can commit before the promise settles.
 * In a caller-managed transaction, after* hooks are deferred to commit.
 */
export interface StoreHooks<T> {
	/** Called before add; return a value to replace what gets stored. */
	beforeAdd?: (value: T) => T | void | Promise<T | void>;
	/** Called after add succeeds. */
	afterAdd?:
		| ((key: IDBValidKey, value: T) => void)
		| ((key: IDBValidKey, value: T) => Promise<void>);
	/** Called before put; return a value to replace what gets stored. */
	beforePut?: (value: T) => T | void | Promise<T | void>;
	/** Called after put succeeds. */
	afterPut?:
		| ((key: IDBValidKey, value: T) => void)
		| ((key: IDBValidKey, value: T) => Promise<void>);
	/** Called before delete. */
	beforeDelete?: ((key: IDBValidKey) => void) | ((key: IDBValidKey) => Promise<void>);
	/** Called after delete succeeds. */
	afterDelete?: ((key: IDBValidKey) => void) | ((key: IDBValidKey) => Promise<void>);
}

/** Entity constructor used to revive plain records on read (never invoked). */
export type EntityClass = abstract new (...args: any[]) => object;

/** Configuration for a single object store. */
export interface StoreConfig {
	/** Property name used as the primary key. */
	keyPath: string;
	/** Auto-generate numeric keys for new records. */
	autoIncrement?: boolean;
	/** Secondary indexes for querying. */
	indexes?: Record<string, IndexConfig>;
	/** Per-store mutation hooks. */
	hooks?: StoreHooks<Record<string, unknown>>;
	/**
	 * Entity class revived on every read via Object.create(prototype) +
	 * Object.assign(plain) — the constructor is never called. Writes store
	 * plain structured-clone data as usual.
	 */
	entityClass?: EntityClass;
}

/** A schema is a map of store names to their configurations. */
export type DBSchema = Record<string, StoreConfig>;

// ─── Database Configuration ───────────────────────────────────

/** SSR behavior strategy. */
export type SSRStrategy = 'noop' | 'throw' | ((operation: string) => void);

/** Configuration passed to `createDB()`. */
export interface DatabaseConfig<TSchema extends DBSchema> {
	/** Database name (must be unique per origin). */
	name: string;
	/** Schema version — increment on every schema change. */
	version: number;
	/** Store definitions. */
	stores: TSchema;
	/**
	 * Global hooks merged per hook name under each store's own hooks
	 * (`{...global, ...perStore}`): a per-store hook overrides the global
	 * hook of the same name; other global hooks still apply.
	 */
	globalHooks?: StoreHooks<Record<string, unknown>>;
	/** SSR behavior: 'noop' (default), 'throw', or custom handler. */
	ssr?: SSRStrategy;
	/** Migration function called during version upgrades. */
	onUpgrade?: (
		db: IDBDatabase,
		oldVersion: number,
		newVersion: number,
		transaction: IDBTransaction
	) => void;
	/** Called when another tab requests a version upgrade. */
	onBlocked?: () => void;
	/** Debug mode — logs all operations to console. */
	debug?: boolean;
	/** Broadcast cross-tab change notifications (default true when BroadcastChannel exists). */
	crossTab?: boolean;
}

// ─── Change Notification Types ────────────────────────────────

/** The type of mutation that occurred. */
export type ChangeType = 'add' | 'put' | 'delete' | 'clear' | 'batch';

/** Event emitted when a store is mutated. */
export interface ChangeEvent {
	type: ChangeType;
	key?: IDBValidKey;
}

/** A function that listens for change events. */
export type ChangeSubscriber = (event: ChangeEvent) => void;

// ─── Store Interface ──────────────────────────────────────────

export interface IQueryBuilder<T> {
	equals(value: IDBValidKey): IQueryBuilder<T>;
	between(
		lower: IDBValidKey,
		upper: IDBValidKey,
		lowerOpen?: boolean,
		upperOpen?: boolean
	): IQueryBuilder<T>;
	above(value: IDBValidKey): IQueryBuilder<T>;
	aboveOrEqual(value: IDBValidKey): IQueryBuilder<T>;
	below(value: IDBValidKey): IQueryBuilder<T>;
	belowOrEqual(value: IDBValidKey): IQueryBuilder<T>;
	/** Union of equals() per value. Clears any single range, and vice versa. */
	anyOf(values: IDBValidKey[]): IQueryBuilder<T>;
	/**
	 * Union this query with another builder for the same store+index.
	 * Throws IDBError if the other store/index differs or it carries
	 * pipeline ops (anyOf/filter/distinct/orderBy/reverse).
	 */
	or(other: IQueryBuilder<T>): IQueryBuilder<T>;
	/** In-memory filter applied after fetching (sync predicate). */
	filter(predicate: (value: T) => boolean): IQueryBuilder<T>;
	/** Dedupe by index key, first wins. */
	distinct(): IQueryBuilder<T>;
	/** In-memory sort by property (undefined last ascending, stable). */
	orderBy(keyPath: string): IQueryBuilder<T>;
	/** Reverse the final order. */
	reverse(): IQueryBuilder<T>;
	/** Limit the number of records returned by toArray(). */
	limit(n: number): IQueryBuilder<T>;
	/** Skip n records before returning results. */
	offset(n: number): IQueryBuilder<T>;
	toArray(): Promise<T[]>;
	first(): Promise<T | undefined>;
	count(): Promise<number>;
}

/** Public interface for a typed object store. */
export interface IStore<T> {
	readonly storeName: string;
	add(value: T): Promise<IDBValidKey>;
	put(value: T): Promise<IDBValidKey>;
	/** Insert multiple records in one atomic readwrite transaction. */
	addMany(values: T[]): Promise<IDBValidKey[]>;
	/** Upsert multiple records in one atomic readwrite transaction. */
	putMany(values: T[]): Promise<IDBValidKey[]>;
	get(key: IDBValidKey): Promise<T | undefined>;
	getAll(): Promise<T[]>;
	getAllFromIndex(
		indexName: string,
		query?: IDBValidKey | IDBKeyRange,
		count?: number
	): Promise<T[]>;
	where(indexName: string): IQueryBuilder<T>;
	delete(key: IDBValidKey): Promise<void>;
	/** Delete multiple records in one atomic readwrite transaction. */
	deleteMany(keys: IDBValidKey[]): Promise<void>;
	clear(): Promise<void>;
	count(): Promise<number>;
}

// ─── Transaction & Import/Export Types ────────────────────────

/** Serialized records for every store in a database. */
export type ExportedDatabase = Record<string, unknown[]>;

/** Options passed to `db.import()`. */
export interface ImportOptions {
	/** Merge with existing records (default true); false clears each store first. */
	merge?: boolean;
}

/** Transaction-scoped stores mapped to the requested store names. */
export type TransactionStores<
	TSchema extends DBSchema,
	K extends Extract<keyof TSchema, string>
> = {
	[P in K]: IStore<Record<string, unknown>>;
};

// ─── Database Interface ───────────────────────────────────────

/** The returned database object — stores are accessed as properties. */
export type Database<TSchema extends DBSchema> = {
	[K in keyof TSchema]: IStore<Record<string, unknown>>;
} & {
	/** Access the raw IDBDatabase promise. */
	getRawDB(): Promise<IDBDatabase>;
	/** Close the database connection. */
	close(): Promise<void>;
	/**
	 * Run a multi-store transaction; rolls back if the callback rejects or a request fails.
	 * Keep awaits inside the callback IDB-only or the tx may commit early.
	 */
	transaction<K extends Extract<keyof TSchema, string>, R>(
		mode: IDBTransactionMode,
		storeNames: K | K[],
		callback: (tx: TransactionStores<TSchema, K>) => R | Promise<R>
	): Promise<R>;
	/** Run a transaction over ALL schema stores; rolls back on callback failure. */
	transaction<R>(
		mode: IDBTransactionMode,
		callback: (tx: TransactionStores<TSchema, Extract<keyof TSchema, string>>) => R | Promise<R>
	): Promise<R>;
	/** Export all schema stores as plain arrays of records (one consistent snapshot). */
	export(): Promise<ExportedDatabase>;
	/** Import records atomically in one readwrite transaction across the payload stores. */
	import(data: ExportedDatabase, options?: ImportOptions): Promise<void>;
};

// ─── Utility Types ────────────────────────────────────────────

/** Record with a guaranteed key (after insert). */
export type WithId<T, K extends keyof T = 'id' extends keyof T ? 'id' : never> = T &
	Required<Pick<T, K>>;

/** Record without the key field (before insert). */
export type WithoutId<T, K extends keyof T = 'id' extends keyof T ? 'id' : never> = Omit<T, K>;

// ─── LiveQuery Interface ──────────────────────────────────────

/** The shape returned by reactive query functions. */
export interface ILiveQuery<T> {
	/** The current query result (reactive via $state). */
	readonly current: T;
	/** Whether the query is currently executing. */
	readonly loading: boolean;
	/** The last error, if any. */
	readonly error: Error | null;
	/** Timestamp (ms) of the last successful query; 0 before first success or on SSR. */
	readonly lastUpdatedAt: number;
	/** Manually trigger a re-query. */
	refresh(): Promise<void>;
	/** Stop observing changes (cleanup). */
	destroy(): void;
}
