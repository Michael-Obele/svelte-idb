import { describe, expect, test, vi } from 'vitest';

import type {
	DatabaseConfig,
	ExportedDatabase,
	IQueryBuilder,
	IStore,
	ImportOptions,
	SSRStrategy
} from '../../src/lib/core/types.ts';
import { createDB, IDBError } from '../../src/lib/index.ts';
import { ChangeNotifier } from '../../src/lib/core/change-notifier.ts';
import { createReactiveDB, type ReactiveDatabase } from '../../src/lib/svelte/index.ts';
import { isBrowser } from '../../src/lib/utils/ssr.ts';

type TestSchema = {
	items: {
		keyPath: string;
		autoIncrement?: boolean;
		indexes?: Record<string, { keyPath: string }>;
	};
};

/** Structural subset shared by Database and ReactiveDatabase. */
interface SSRDB {
	items: IStore<Record<string, unknown>>;
	close(): Promise<void>;
	getRawDB(): Promise<IDBDatabase>;
	transaction<R>(
		mode: IDBTransactionMode,
		storeNames: 'items' | ['items'] | Array<'items'>,
		callback: (tx: Record<string, IStore<Record<string, unknown>>>) => R | Promise<R>
	): Promise<R>;
	export(): Promise<ExportedDatabase>;
	import(data: ExportedDatabase, options?: ImportOptions): Promise<void>;
}

function makeConfig(ssr?: SSRStrategy): DatabaseConfig<TestSchema> {
	return {
		name: `svelte-idb-ssr-${crypto.randomUUID()}`,
		version: 1,
		ssr,
		stores: {
			items: {
				keyPath: 'id',
				indexes: { byStatus: { keyPath: 'status' } }
			}
		}
	};
}

const factories = [
	['createDB', (config: DatabaseConfig<TestSchema>) => createDB(config) as unknown as SSRDB],
	[
		'createReactiveDB',
		(config: DatabaseConfig<TestSchema>) => createReactiveDB(config) as unknown as SSRDB
	]
] as const;

describe.each(factories)('%s in a node environment (no indexedDB)', (_name, create) => {
	test('has no indexedDB global and isBrowser() is false', () => {
		expect(typeof globalThis.indexedDB).toBe('undefined');
		expect(isBrowser()).toBe(false);
	});

	test('noop strategy returns safe defaults for every store operation', async () => {
		const db = create(makeConfig());

		await expect(db.items.add({ id: 1 })).resolves.toBe(0);
		await expect(db.items.put({ id: 1 })).resolves.toBe(0);
		await expect(db.items.addMany([{ id: 1 }, { id: 2 }])).resolves.toEqual([]);
		await expect(db.items.putMany([{ id: 1 }])).resolves.toEqual([]);
		await expect(db.items.get(1)).resolves.toBeUndefined();
		await expect(db.items.getAll()).resolves.toEqual([]);
		await expect(db.items.getAllFromIndex('byStatus', 'done')).resolves.toEqual([]);
		await expect(db.items.count()).resolves.toBe(0);
		await expect(db.items.delete(1)).resolves.toBeUndefined();
		await expect(db.items.deleteMany([1, 2])).resolves.toBeUndefined();
		await expect(db.items.clear()).resolves.toBeUndefined();

		// limit/offset and range chains are harmless no-ops on the SSR builder.
		const builder: IQueryBuilder<Record<string, unknown>> = db.items
			.where('byStatus')
			.equals('done')
			.limit(5)
			.offset(2)
			.between('a', 'z');
		await expect(builder.toArray()).resolves.toEqual([]);
		await expect(builder.first()).resolves.toBeUndefined();
		await expect(builder.count()).resolves.toBe(0);
	});

	test("ssr:'throw' throws on store calls and rejects async database methods", async () => {
		const db = create(makeConfig('throw'));

		expect(() => db.items.add({ id: 1 })).toThrow(/\[svelte-idb\] SSR: attempted "add"/);
		expect(() => db.items.put({ id: 1 })).toThrow(/attempted "put"/);
		expect(() => db.items.addMany([{ id: 1 }])).toThrow(/attempted "addMany"/);
		expect(() => db.items.putMany([{ id: 1 }])).toThrow(/attempted "putMany"/);
		expect(() => db.items.get(1)).toThrow(/attempted "get"/);
		expect(() => db.items.getAll()).toThrow(/attempted "getAll"/);
		expect(() => db.items.getAllFromIndex('byStatus', 'done')).toThrow(
			/attempted "getAllFromIndex"/
		);
		expect(() => db.items.count()).toThrow(/attempted "count"/);
		expect(() => db.items.delete(1)).toThrow(/attempted "delete"/);
		expect(() => db.items.deleteMany([1])).toThrow(/attempted "deleteMany"/);
		expect(() => db.items.clear()).toThrow(/attempted "clear"/);
		expect(() => db.items.where('byStatus').equals('done').limit(3).offset(1).toArray()).toThrow(
			/attempted "items\.where\(byStatus\)\.where\.toArray"/
		);
		expect(() => db.items.where('byStatus').first()).toThrow(
			/attempted "items\.where\(byStatus\)\.where\.first"/
		);
		expect(() => db.items.where('byStatus').count()).toThrow(
			/attempted "items\.where\(byStatus\)\.where\.count"/
		);

		await expect(db.transaction('readwrite', 'items', () => 'ok')).rejects.toThrow(
			/attempted "transaction"/
		);
		await expect(db.export()).rejects.toThrow(/attempted "export"/);
		await expect(db.import({ items: [] })).rejects.toThrow(/attempted "import"/);
		await expect(db.close()).resolves.toBeUndefined();
	});

	test('custom ssr handler is called with operation names', async () => {
		const operations: string[] = [];
		const db = create(
			makeConfig((operation) => {
				operations.push(operation);
			})
		);

		await db.items.add({ id: 1 });
		await db.items.get(1);
		await db.items.where('byStatus').equals('done').limit(2).offset(1).toArray();
		await db.transaction('readwrite', 'items', async (tx) => {
			return tx.items.put({ id: 2 });
		});
		await db.export();
		await db.import({ items: [{ id: 1 }] });

		expect(operations).toEqual([
			'add',
			'get',
			'items.where(byStatus).where.toArray',
			'transaction',
			'put',
			'export',
			'import'
		]);
	});

	test('transaction() noop runs callback with noop stores and resolves its return value', async () => {
		const db = create(makeConfig());

		const result = await db.transaction('readwrite', ['items'], async (tx) => {
			expect(Object.keys(tx)).toEqual(['items']);
			expect(tx.items.storeName).toBe('items');
			await expect(tx.items.add({ id: 1 })).resolves.toBe(0);
			await expect(tx.items.getAll()).resolves.toEqual([]);
			return { committed: true };
		});

		expect(result).toEqual({ committed: true });
	});

	test("transaction() with ssr:'throw' surfaces the throw", async () => {
		const db = create(makeConfig('throw'));
		let called = false;

		await expect(
			db.transaction('readwrite', 'items', () => {
				called = true;
				return 'ok';
			})
		).rejects.toThrow(/SSR: attempted "transaction"/);
		expect(called).toBe(false);
	});

	test('export() returns {}, import() resolves, and close() resolves', async () => {
		const operations: string[] = [];
		const db = create(
			makeConfig((operation) => {
				operations.push(operation);
			})
		);

		await expect(db.export()).resolves.toEqual({});
		await expect(db.import({ items: [{ id: 1 }] })).resolves.toBeUndefined();
		await expect(db.close()).resolves.toBeUndefined();
		expect(operations).toEqual(['export', 'import']);
	});

	test('SSR query builder limit/offset throw RangeError identically', () => {
		const db = create(makeConfig());
		expect(() => db.items.where('byStatus').limit(-1)).toThrow(RangeError);
		expect(() => db.items.where('byStatus').offset(1.5)).toThrow(RangeError);
	});

	test('empty transaction storeNames rejects with IDBError', async () => {
		const db = create(makeConfig());
		await expect(db.transaction('readwrite', [], () => 'ok')).rejects.toBeInstanceOf(IDBError);
	});

	test('getRawDB() rejects on the server and throws sync with ssr:throw', async () => {
		const db = create(makeConfig());
		await expect(db.getRawDB()).rejects.toThrow(/server/);

		const throwing = create(makeConfig('throw'));
		expect(() => throwing.getRawDB()).toThrow(/attempted "getRawDB"/);
	});
});

describe('createReactiveDB SSR live queries', () => {
	test('liveAll, liveGet, liveCount, and liveWhere are inert with loading=false', () => {
		const db = createReactiveDB(makeConfig());

		const all = db.items.liveAll();
		expect(all.current).toEqual([]);
		expect(all.loading).toBe(false);
		expect(all.error).toBeNull();
		expect(all.lastUpdatedAt).toBe(0);

		const one = db.items.liveGet(1);
		expect(one.current).toBeUndefined();
		expect(one.loading).toBe(false);
		expect(one.lastUpdatedAt).toBe(0);

		const count = db.items.liveCount();
		expect(count.current).toBe(0);
		expect(count.loading).toBe(false);
		expect(count.lastUpdatedAt).toBe(0);

		const filtered = db.items.liveWhere('byStatus').equals('done').limit(5).offset(1).toArray();
		expect(filtered.current).toEqual([]);
		expect(filtered.loading).toBe(false);
		expect(filtered.error).toBeNull();
		expect(filtered.lastUpdatedAt).toBe(0);

		const first = db.items.liveWhere('byStatus').aboveOrEqual('a').first();
		expect(first.current).toBeUndefined();
		expect(first.loading).toBe(false);

		const liveCount = db.items.liveWhere('byStatus').below('z').count();
		expect(liveCount.current).toBe(0);
		expect(liveCount.loading).toBe(false);

		filtered.destroy();
	});

	test("reactive ssr:'throw' leaves live queries inert but throws on direct CRUD", () => {
		const db = createReactiveDB<TestSchema>(makeConfig('throw')) as ReactiveDatabase<TestSchema>;

		const all = db.items.liveAll();
		expect(all.current).toEqual([]);
		expect(all.loading).toBe(false);

		const filtered = db.items.liveWhere('byStatus').equals('done').toArray();
		expect(filtered.current).toEqual([]);
		expect(filtered.loading).toBe(false);

		expect(() => db.items.add({ id: 1 })).toThrow(/attempted "add"/);
	});

	test('reactive transaction, export, import, and close follow SSR strategies', async () => {
		const operations: string[] = [];
		const db = createReactiveDB(
			makeConfig((operation) => {
				operations.push(operation);
			})
		);

		const value = await db.transaction('readwrite', 'items', async (tx) => {
			await tx.items.put({ id: 1 });
			return 'tx-done';
		});
		expect(value).toBe('tx-done');
		await expect(db.export()).resolves.toEqual({});
		await expect(db.import({ items: [] })).resolves.toBeUndefined();
		await expect(db.close()).resolves.toBeUndefined();
		expect(operations).toEqual(['transaction', 'put', 'export', 'import']);
	});

	test('refresh() is inert on the server (lastUpdatedAt stays 0)', async () => {
		const db = createReactiveDB(makeConfig());
		const all = db.items.liveAll();
		await all.refresh();
		expect(all.current).toEqual([]);
		expect(all.loading).toBe(false);
		expect(all.lastUpdatedAt).toBe(0);

		const custom = db.liveQuery(() => Promise.resolve(['x']), ['items']);
		await custom.refresh();
		expect(custom.current).toBeUndefined();
		expect(custom.lastUpdatedAt).toBe(0);
	});
});

describe('window without IndexedDB', () => {
	test('createDB and createReactiveDB throw a clear IDBError', () => {
		vi.stubGlobal('window', {});
		try {
			expect(() => createDB(makeConfig())).toThrow(IDBError);
			expect(() => createDB(makeConfig())).toThrow(/IndexedDB is not available/);
			expect(() => createReactiveDB(makeConfig())).toThrow(/IndexedDB is not available/);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe('reserved store names', () => {
	const reserved = [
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
	];

	test.each(reserved)('rejects store named %s in both factories', (name) => {
		const config = {
			...makeConfig(),
			stores: { [name]: { keyPath: 'id' } }
		} as DatabaseConfig<TestSchema>;
		expect(() => createDB(config)).toThrow(IDBError);
		expect(() => createDB(config)).toThrow(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
		expect(() => createReactiveDB(config)).toThrow(IDBError);
	});
});

describe('ChangeNotifier cross-tab setup', () => {
	test('a throwing BroadcastChannel constructor is swallowed', async () => {
		vi.stubGlobal(
			'BroadcastChannel',
			class {
				constructor() {
					throw new Error('no channel');
				}
			}
		);
		try {
			const notifier = new ChangeNotifier();
			expect(() => notifier.enableCrossTab('svelte-idb:test')).not.toThrow();

			let calls = 0;
			notifier.subscribe('items', () => {
				calls += 1;
			});
			notifier.notify('items', { type: 'add', key: 1 });
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(calls).toBe(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
