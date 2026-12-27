import { afterEach, describe, expect, test, vi } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import type { ILiveQuery } from '../../src/lib/core/types.ts';
import { createReactiveDB } from '../../src/lib/svelte/index.ts';
import { ReactiveStore } from '../../src/lib/svelte/reactive-store.svelte.ts';

function createParityDB(name: string) {
	return createReactiveDB({
		name,
		version: 1,
		stores: {
			todos: {
				keyPath: 'id',
				autoIncrement: true,
				indexes: {
					byStatus: { keyPath: 'status' },
					byScore: { keyPath: 'score' }
				}
			},
			logs: { keyPath: 'id', autoIncrement: true }
		}
	});
}

async function waitForIdle<T>(query: ILiveQuery<T>): Promise<void> {
	await expect.poll(() => query.loading).toBe(false);
}

type Todo = { id?: number; title: string; score: number; status: string };

describe('reactive layer parity', () => {
	const dbNames: string[] = [];
	const openDBs: Array<{ close(): Promise<void> }> = [];

	function makeDB(): ReturnType<typeof createParityDB> {
		const name = `svelte-idb-reactive-parity-${crypto.randomUUID()}`;
		dbNames.push(name);
		const currentDB = createParityDB(name);
		openDBs.push(currentDB);
		return currentDB;
	}

	afterEach(async () => {
		vi.unstubAllGlobals();
		while (openDBs.length > 0) {
			await openDBs.pop()!.close();
		}
		while (dbNames.length > 0) {
			await deleteDatabase(dbNames.pop()!);
		}
	});

	test('liveWhere equals reacts to add, put, and delete without manual refresh', async () => {
		const db = makeDB();
		await db.todos.addMany([
			{ title: 'A', score: 10, status: 'open' },
			{ title: 'B', score: 20, status: 'done' },
			{ title: 'C', score: 30, status: 'open' }
		]);

		const doneTodos = db.todos.liveWhere('byStatus').equals('done').toArray();
		expect(doneTodos.current).toEqual([]);
		await waitForIdle(doneTodos);
		expect(doneTodos.current.map((row) => row.title)).toEqual(['B']);

		await db.todos.add({ title: 'D', score: 40, status: 'done' });
		await expect.poll(() => doneTodos.current.map((row) => row.title)).toEqual(['B', 'D']);

		await db.todos.put({ id: 4, title: 'D', score: 40, status: 'open' });
		await expect.poll(() => doneTodos.current.map((row) => row.title)).toEqual(['B']);

		await db.todos.delete(2);
		await expect.poll(() => doneTodos.current).toEqual([]);

		doneTodos.destroy();
		await db.todos.add({ title: 'E', score: 50, status: 'done' });
		await new Promise((resolve) => window.setTimeout(resolve, 25));
		expect(doneTodos.current).toEqual([]);
	});

	test('liveWhere range, limit/offset, first and count stay in sync with mutations', async () => {
		const db = makeDB();
		await db.todos.addMany([
			{ title: 'A', score: 10, status: 'open' },
			{ title: 'B', score: 20, status: 'done' },
			{ title: 'C', score: 30, status: 'open' }
		]);

		const ranked = db.todos.liveWhere('byScore').between(10, 35).offset(1).limit(2).toArray();
		const firstHigh = db.todos.liveWhere('byScore').above(20).first();
		const highCount = db.todos.liveWhere('byScore').aboveOrEqual(20).limit(1).count();

		await waitForIdle(ranked);
		await waitForIdle(firstHigh);
		await waitForIdle(highCount);
		expect(ranked.current.map((row) => row.title)).toEqual(['B', 'C']);
		expect((firstHigh.current as Todo | undefined)?.title).toBe('C');
		expect(highCount.current).toBe(2);

		await db.todos.add({ title: 'D', score: 25, status: 'done' });
		await expect.poll(() => ranked.current.map((row) => row.title)).toEqual(['B', 'D']);
		await expect.poll(() => (firstHigh.current as Todo | undefined)?.title).toBe('D');
		await expect.poll(() => highCount.current).toBe(3);

		await db.todos.delete(4);
		await expect.poll(() => highCount.current).toBe(2);
		await expect.poll(() => (firstHigh.current as Todo | undefined)?.title).toBe('C');
		await expect.poll(() => ranked.current.map((row) => row.title)).toEqual(['B', 'C']);

		ranked.destroy();
		firstHigh.destroy();
		highCount.destroy();
	});

	test('liveWhere supports every range method and immutable chaining', async () => {
		const db = makeDB();
		await db.todos.addMany([
			{ title: 'A', score: 10, status: 'open' },
			{ title: 'B', score: 20, status: 'done' },
			{ title: 'C', score: 30, status: 'open' }
		]);

		const base = db.todos.liveWhere('byScore');
		const queries = [
			base.equals(20).toArray(),
			base.above(20).toArray(),
			base.aboveOrEqual(20).toArray(),
			base.below(20).toArray(),
			base.belowOrEqual(20).toArray(),
			base.between(10, 30, true, true).toArray()
		];
		await Promise.all(queries.map(waitForIdle));

		expect(queries.map((q) => q.current.map((row) => row.title))).toEqual([
			['B'],
			['C'],
			['B', 'C'],
			['A'],
			['A', 'B'],
			['B']
		]);

		for (const query of queries) query.destroy();
	});

	test('reactive transaction passes ReactiveStore instances and refreshes liveAll on commit', async () => {
		const db = makeDB();
		const allTodos = db.todos.liveAll();
		const allLogs = db.logs.liveAll();
		await waitForIdle(allTodos);
		await waitForIdle(allLogs);

		const result = await db.transaction('readwrite', ['todos', 'logs'], async (tx) => {
			expect(tx.todos).toBeInstanceOf(ReactiveStore);
			expect(tx.logs).toBeInstanceOf(ReactiveStore);
			expect(typeof tx.todos.liveWhere).toBe('function');

			const todoId = await tx.todos.add({ title: 'Committed', score: 10, status: 'open' });
			await tx.todos.putMany([{ id: todoId, title: 'Updated', score: 20, status: 'done' }]);
			await tx.logs.add({ message: 'created' });
			return todoId;
		});

		expect(result).toBe(1);
		await expect.poll(() => allTodos.current.map((row) => row.title)).toEqual(['Updated']);
		await expect.poll(() => allLogs.current).toEqual([{ id: 1, message: 'created' }]);

		await expect(
			db.transaction('readwrite', ['todos', 'logs'], async (tx) => {
				await tx.todos.add({ title: 'Doomed', score: 99, status: 'done' });
				await tx.logs.add({ message: 'doomed' });
				throw new Error('rollback on purpose');
			})
		).rejects.toThrow(/rollback on purpose/);

		await new Promise((resolve) => window.setTimeout(resolve, 25));
		expect(allTodos.current).toEqual([{ id: 1, title: 'Updated', score: 20, status: 'done' }]);
		expect(allLogs.current).toEqual([{ id: 1, message: 'created' }]);

		allTodos.destroy();
		allLogs.destroy();
	});

	test('live* methods on transaction-scoped stores throw; database-level stores still work', async () => {
		const db = makeDB();

		await db.transaction('readwrite', 'todos', async (tx) => {
			expect(() => tx.todos.liveAll()).toThrow(/transaction-scoped store.*database-level/);
			expect(() => tx.todos.liveGet(1)).toThrow(/database-level/);
			expect(() => tx.todos.liveCount()).toThrow(/database-level/);
			expect(() => tx.todos.liveWhere('byStatus')).toThrow(/database-level/);
			await tx.todos.add({ title: 'Tx row', score: 1, status: 'open' });
		});

		const all = db.todos.liveAll();
		await waitForIdle(all);
		expect(all.current.map((row) => row.title)).toEqual(['Tx row']);
		all.destroy();
	});

	test('overlapping liveQuery refreshes: only the latest run mutates state', async () => {
		const db = makeDB();
		const resolvers: Array<(value: string[]) => void> = [];
		const query = db.liveQuery<string[]>(
			() =>
				new Promise<string[]>((resolve) => {
					resolvers.push(resolve);
				}),
			['todos']
		);

		// Initial run is resolvers[0]; start two overlapping refreshes.
		const staleRun = query.refresh();
		const latestRun = query.refresh();
		expect(resolvers).toHaveLength(3);

		// Latest settles first and wins.
		resolvers[2](['latest']);
		await latestRun;
		expect(query.current).toEqual(['latest']);
		expect(query.loading).toBe(false);

		// A stale run settling afterwards must not overwrite state.
		resolvers[1](['stale']);
		await staleRun;
		expect(query.current).toEqual(['latest']);
		expect(query.loading).toBe(false);
		query.destroy();
	});

	test('a stale liveQuery run settling first does not clear loading', async () => {
		const db = makeDB();
		const resolvers: Array<(value: string[]) => void> = [];
		const query = db.liveQuery<string[]>(
			() =>
				new Promise<string[]>((resolve) => {
					resolvers.push(resolve);
				}),
			['todos']
		);

		const staleRun = query.refresh();
		const latestRun = query.refresh();
		resolvers[1](['stale']);
		await staleRun;
		expect(query.loading).toBe(true);

		resolvers[2](['latest']);
		await latestRun;
		expect(query.current).toEqual(['latest']);
		expect(query.loading).toBe(false);
		query.destroy();
	});

	test('export and import round-trip through a reactive database and trigger live queries', async () => {
		const source = makeDB();
		await source.todos.add({ title: 'Imported', score: 42, status: 'done' });
		await source.logs.add({ message: 'entry' });

		const snapshot = await source.export();
		expect(snapshot.todos).toEqual([{ id: 1, title: 'Imported', score: 42, status: 'done' }]);

		const target = makeDB();
		const liveTodos = target.todos.liveAll();
		await waitForIdle(liveTodos);

		await target.import(snapshot);
		await expect.poll(() => liveTodos.current.map((row) => row.title)).toEqual(['Imported']);
		await expect(target.logs.getAll()).resolves.toEqual([{ id: 1, message: 'entry' }]);

		await target.import(
			{ todos: [{ id: 2, title: 'Replaced', score: 1, status: 'open' }] },
			{ merge: false }
		);
		await expect.poll(() => liveTodos.current.map((row) => row.title)).toEqual(['Replaced']);

		liveTodos.destroy();
	});

	test('lastUpdatedAt tracks successful queries, survives mutation updates, and stops after destroy', async () => {
		const db = makeDB();
		const query = db.todos.liveWhere('byStatus').equals('done').toArray();
		expect(query.lastUpdatedAt).toBe(0);

		await waitForIdle(query);
		const firstStamp = query.lastUpdatedAt;
		expect(firstStamp).toBeGreaterThan(0);

		await db.todos.add({ title: 'New', score: 10, status: 'done' });
		await expect.poll(() => query.current).toHaveLength(1);
		const secondStamp = query.lastUpdatedAt;
		expect(secondStamp).toBeGreaterThanOrEqual(firstStamp);

		query.destroy();
		await db.todos.add({ title: 'Ignored', score: 20, status: 'done' });
		await new Promise((resolve) => window.setTimeout(resolve, 25));
		expect(query.current).toHaveLength(1);
		expect(query.lastUpdatedAt).toBe(secondStamp);
	});

	// SSR-strategy coverage lives in tests/node/ssr.test.ts; here a real
	// browser window cannot be stubbed away, so assert the missing-IDB throw.
	test('createReactiveDB throws IDBError when window exists but indexedDB is missing', () => {
		vi.stubGlobal('indexedDB', undefined);
		try {
			expect(() =>
				createReactiveDB({
					name: 'svelte-idb-reactive-no-idb',
					version: 1,
					stores: { todos: { keyPath: 'id', autoIncrement: true } }
				})
			).toThrow(/IndexedDB is not available/);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
