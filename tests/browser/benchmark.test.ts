/**
 * Benchmarks: svelte-idb vs Dexie vs raw IndexedDB.
 *
 * Every scenario+library pair runs on a fresh database. Timings are logged as
 * compact table lines for reference; assertions cover correctness only, never
 * timing thresholds.
 *
 * The live-update path (liveAll / liveWhere) is deliberately excluded: Dexie
 * has no equivalent without its liveQuery adapter, so faking a comparison here
 * would be misleading.
 */

import { Dexie, type Table } from 'dexie';
import { describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB } from '../../src/lib/index.ts';

type Row = {
	id: number;
	status: 'even' | 'odd';
	value: string;
};

function makeRows(count: number): Row[] {
	return Array.from({ length: count }, (_, index) => ({
		id: index + 1,
		status: index % 2 === 0 ? 'even' : 'odd',
		value: `row-${index + 1}`
	}));
}

function uniqueName(scenario: string, lib: string): string {
	return `svelte-idb-bench-${scenario}-${lib}-${crypto.randomUUID()}`;
}

function openRaw(name: string): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(name, 1);
		request.onupgradeneeded = () => {
			const db = request.result;
			const store = db.createObjectStore('items', { keyPath: 'id' });
			store.createIndex('byStatus', 'status');
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

class BenchDexie extends Dexie {
	items!: Table<Row, number>;

	constructor(name: string) {
		super(name);
		this.version(1).stores({ items: 'id, status' });
	}
}

function rawAdd(db: IDBDatabase, row: Row): Promise<IDBValidKey> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction('items', 'readwrite');
		const request = tx.objectStore('items').add(row);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
		tx.onerror = () => reject(tx.error);
	});
}

function rawBulkAdd(db: IDBDatabase, rows: Row[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction('items', 'readwrite');
		const store = tx.objectStore('items');
		for (const row of rows) store.add(row);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
	});
}

function rawCount(db: IDBDatabase): Promise<number> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction('items', 'readonly');
		const request = tx.objectStore('items').count();
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

function rawGetAll(db: IDBDatabase): Promise<Row[]> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction('items', 'readonly');
		const request = tx.objectStore('items').getAll();
		request.onsuccess = () => resolve(request.result as Row[]);
		request.onerror = () => reject(request.error);
	});
}

function rawIndexEquals(db: IDBDatabase, status: Row['status']): Promise<Row[]> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction('items', 'readonly');
		const request = tx.objectStore('items').index('byStatus').getAll(status);
		request.onsuccess = () => resolve(request.result as Row[]);
		request.onerror = () => reject(request.error);
	});
}

function log(scenario: string, lib: string, result: string): void {
	console.log(`  ${scenario.padEnd(13)} | ${lib.padEnd(11)} | ${result}`);
}

describe('IndexedDB benchmarks (correctness assertions, timings logged only)', () => {
	test('insert-one: average of 50 single inserts on a fresh DB', async () => {
		const rows = makeRows(50);
		const scenario = 'insert-one';

		// svelte-idb
		{
			const name = uniqueName(scenario, 'svelte-idb');
			const db = createDB({
				name,
				version: 1,
				stores: { items: { keyPath: 'id', indexes: { byStatus: { keyPath: 'status' } } } }
			});
			let total = 0;
			let lastKey: IDBValidKey = 0;
			for (const row of rows) {
				const start = performance.now();
				lastKey = await db.items.add(row);
				total += performance.now() - start;
			}
			expect(lastKey).toBe(50);
			expect(await db.items.count()).toBe(50);
			log(scenario, 'svelte-idb', `${(total / rows.length).toFixed(3)} ms/op`);
			await db.close();
			await deleteDatabase(name);
		}

		// Dexie
		{
			const name = uniqueName(scenario, 'dexie');
			const db = new BenchDexie(name);
			await db.open();
			let total = 0;
			let lastKey = 0;
			for (const row of rows) {
				const start = performance.now();
				lastKey = await db.items.add(row);
				total += performance.now() - start;
			}
			expect(lastKey).toBe(50);
			expect(await db.items.count()).toBe(50);
			log(scenario, 'dexie', `${(total / rows.length).toFixed(3)} ms/op`);
			await db.delete();
		}

		// raw IndexedDB
		{
			const name = uniqueName(scenario, 'raw-idb');
			const db = await openRaw(name);
			let total = 0;
			let lastKey: IDBValidKey = 0;
			for (const row of rows) {
				const start = performance.now();
				lastKey = await rawAdd(db, row);
				total += performance.now() - start;
			}
			expect(lastKey).toBe(50);
			expect(await rawCount(db)).toBe(50);
			log(scenario, 'raw-idb', `${(total / rows.length).toFixed(3)} ms/op`);
			db.close();
			await deleteDatabase(name);
		}
	}, 60_000);

	test('insert-many: 1000 rows in one bulk operation on a fresh DB', async () => {
		const rows = makeRows(1000);
		const scenario = 'insert-many';

		// svelte-idb
		{
			const name = uniqueName(scenario, 'svelte-idb');
			const db = createDB({
				name,
				version: 1,
				stores: { items: { keyPath: 'id', indexes: { byStatus: { keyPath: 'status' } } } }
			});
			const start = performance.now();
			const keys = await db.items.addMany(rows);
			const elapsed = performance.now() - start;
			expect(keys.length).toBe(1000);
			expect(keys[999]).toBe(1000);
			expect(await db.items.count()).toBe(1000);
			log(scenario, 'svelte-idb', `${elapsed.toFixed(2)} ms (1000 rows)`);
			await db.close();
			await deleteDatabase(name);
		}

		// Dexie
		{
			const name = uniqueName(scenario, 'dexie');
			const db = new BenchDexie(name);
			await db.open();
			const start = performance.now();
			const key = await db.items.bulkAdd(rows);
			const elapsed = performance.now() - start;
			expect(key).toBe(1000);
			expect(await db.items.count()).toBe(1000);
			log(scenario, 'dexie', `${elapsed.toFixed(2)} ms (1000 rows)`);
			await db.delete();
		}

		// raw IndexedDB
		{
			const name = uniqueName(scenario, 'raw-idb');
			const db = await openRaw(name);
			const start = performance.now();
			await rawBulkAdd(db, rows);
			const elapsed = performance.now() - start;
			const all = await rawGetAll(db);
			expect(all.length).toBe(1000);
			log(scenario, 'raw-idb', `${elapsed.toFixed(2)} ms (1000 rows)`);
			db.close();
			await deleteDatabase(name);
		}
	}, 60_000);

	test('read-all: read 1000 rows from a fresh DB', async () => {
		const rows = makeRows(1000);
		const scenario = 'read-all';

		// svelte-idb
		{
			const name = uniqueName(scenario, 'svelte-idb');
			const db = createDB({
				name,
				version: 1,
				stores: { items: { keyPath: 'id', indexes: { byStatus: { keyPath: 'status' } } } }
			});
			await db.items.addMany(rows);
			const start = performance.now();
			const result = await db.items.getAll();
			const elapsed = performance.now() - start;
			expect(result.length).toBe(1000);
			expect(result[999]).toEqual(rows[999]);
			log(scenario, 'svelte-idb', `${elapsed.toFixed(2)} ms (1000 rows)`);
			await db.close();
			await deleteDatabase(name);
		}

		// Dexie
		{
			const name = uniqueName(scenario, 'dexie');
			const db = new BenchDexie(name);
			await db.items.bulkAdd(rows);
			const start = performance.now();
			const result = await db.items.toArray();
			const elapsed = performance.now() - start;
			expect(result.length).toBe(1000);
			expect(result[999]).toEqual(rows[999]);
			log(scenario, 'dexie', `${elapsed.toFixed(2)} ms (1000 rows)`);
			await db.delete();
		}

		// raw IndexedDB
		{
			const name = uniqueName(scenario, 'raw-idb');
			const db = await openRaw(name);
			await rawBulkAdd(db, rows);
			const start = performance.now();
			const result = await rawGetAll(db);
			const elapsed = performance.now() - start;
			expect(result.length).toBe(1000);
			expect(result[999]).toEqual(rows[999]);
			log(scenario, 'raw-idb', `${elapsed.toFixed(2)} ms (1000 rows)`);
			db.close();
			await deleteDatabase(name);
		}
	}, 60_000);

	test('indexed-read: where equals on secondary index over 1000 rows', async () => {
		const rows = makeRows(1000);
		const scenario = 'indexed-read';

		// svelte-idb
		{
			const name = uniqueName(scenario, 'svelte-idb');
			const db = createDB({
				name,
				version: 1,
				stores: { items: { keyPath: 'id', indexes: { byStatus: { keyPath: 'status' } } } }
			});
			await db.items.addMany(rows);
			const start = performance.now();
			const result = await db.items.where('byStatus').equals('even').toArray();
			const elapsed = performance.now() - start;
			expect(result.length).toBe(500);
			expect(result.every((row) => row.status === 'even')).toBe(true);
			log(scenario, 'svelte-idb', `${elapsed.toFixed(2)} ms (500 matches)`);
			await db.close();
			await deleteDatabase(name);
		}

		// Dexie
		{
			const name = uniqueName(scenario, 'dexie');
			const db = new BenchDexie(name);
			await db.items.bulkAdd(rows);
			const start = performance.now();
			const result = await db.items.where('status').equals('even').toArray();
			const elapsed = performance.now() - start;
			expect(result.length).toBe(500);
			expect(result.every((row) => row.status === 'even')).toBe(true);
			log(scenario, 'dexie', `${elapsed.toFixed(2)} ms (500 matches)`);
			await db.delete();
		}

		// raw IndexedDB
		{
			const name = uniqueName(scenario, 'raw-idb');
			const db = await openRaw(name);
			await rawBulkAdd(db, rows);
			const start = performance.now();
			const result = await rawIndexEquals(db, 'even');
			const elapsed = performance.now() - start;
			expect(result.length).toBe(500);
			expect(result.every((row) => row.status === 'even')).toBe(true);
			log(scenario, 'raw-idb', `${elapsed.toFixed(2)} ms (500 matches)`);
			db.close();
			await deleteDatabase(name);
		}
	}, 60_000);
});
