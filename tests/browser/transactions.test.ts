import { afterEach, describe, expect, test, vi } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import {
	createDB,
	IDBConstraintError,
	IDBError,
	IDBNotFoundError,
	type ChangeEvent
} from '../../src/lib/index.ts';
import type { ChangeNotifier } from '../../src/lib/core/change-notifier.ts';

function createTxDB(name: string, hooksEnabled = false) {
	return createDB({
		name,
		version: 1,
		stores: {
			users: {
				keyPath: 'id',
				hooks: hooksEnabled
					? {
							afterAdd: () => {},
							afterPut: () => {},
							afterDelete: () => {}
						}
					: undefined
			},
			posts: {
				keyPath: 'id',
				autoIncrement: true,
				indexes: {
					byUser: { keyPath: 'userId' },
					byTitle: { keyPath: 'title' },
					bySlug: { keyPath: 'slug', unique: true }
				}
			}
		}
	});
}

describe('multi-store transactions', () => {
	let dbName = '';
	let db: { close(): Promise<void> } | undefined;

	afterEach(async () => {
		vi.unstubAllGlobals();
		if (db) {
			await db.close();
			db = undefined;
		}

		if (dbName) {
			await deleteDatabase(dbName);
			dbName = '';
		}
	});

	test('commits across two stores, returns the callback result, and notifies once per touched store', async () => {
		dbName = `svelte-idb-tx-commit-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		const userEvents: ChangeEvent[] = [];
		const postEvents: ChangeEvent[] = [];
		const notifier = (currentDB as unknown as { __notifier: ChangeNotifier }).__notifier;
		const stopUsers = notifier.subscribe('users', (event) => userEvents.push(event));
		const stopPosts = notifier.subscribe('posts', (event) => postEvents.push(event));

		const result = await currentDB.transaction('readwrite', ['users', 'posts'], async (tx) => {
			expect(await tx.users.get(1)).toBeUndefined();
			const userId = await tx.users.add({ id: 1, name: 'Alice' });
			const postId = await tx.posts.add({ title: 'Hello', userId, slug: 'hello' });
			return { userId, postId };
		});

		expect(result).toEqual({ userId: 1, postId: 1 });
		await Promise.resolve();
		await Promise.resolve();
		expect(userEvents).toEqual([{ type: 'batch' }]);
		expect(postEvents).toEqual([{ type: 'batch' }]);

		await expect(currentDB.users.get(1)).resolves.toEqual({ id: 1, name: 'Alice' });
		await expect(currentDB.posts.getAll()).resolves.toEqual([
			{ id: 1, title: 'Hello', userId: 1, slug: 'hello' }
		]);
		stopUsers();
		stopPosts();
	});

	test('rolls back both stores when the callback throws and never notifies', async () => {
		dbName = `svelte-idb-tx-throw-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		const events: string[] = [];
		const notifier = (currentDB as unknown as { __notifier: ChangeNotifier }).__notifier;
		const stopUsers = notifier.subscribe('users', () => events.push('users'));
		const stopPosts = notifier.subscribe('posts', () => events.push('posts'));

		await expect(
			currentDB.transaction('readwrite', ['users', 'posts'], async (tx) => {
				await tx.users.add({ id: 1, name: 'Alice' });
				await tx.posts.add({ title: 'Doomed', userId: 1, slug: 'doomed' });
				throw new Error('abort on purpose');
			})
		).rejects.toThrow(/abort on purpose/);

		await expect(
			currentDB.transaction('readwrite', ['users', 'posts'], async (tx) => {
				await tx.users.add({ id: 1, name: 'Alice' });
				throw new Error('wrapped error');
			})
		).rejects.toBeInstanceOf(IDBError);

		await Promise.resolve();
		await Promise.resolve();
		expect(events).toEqual([]);
		await expect(currentDB.users.count()).resolves.toBe(0);
		await expect(currentDB.posts.count()).resolves.toBe(0);
		stopUsers();
		stopPosts();
	});

	test('rolls back on a mid-transaction constraint error', async () => {
		dbName = `svelte-idb-tx-constraint-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		await expect(
			currentDB.transaction('readwrite', ['users', 'posts'], async (tx) => {
				await tx.users.add({ id: 1, name: 'Alice' });
				await tx.posts.add({ title: 'First', userId: 1, slug: 'same' });
				await tx.posts.add({ title: 'Duplicate', userId: 1, slug: 'same' });
				return 'should not resolve';
			})
		).rejects.toBeInstanceOf(IDBConstraintError);

		await expect(currentDB.users.count()).resolves.toBe(0);
		await expect(currentDB.posts.count()).resolves.toBe(0);
	});

	test('tx-scoped where() and bulk operations use the shared transaction', async () => {
		dbName = `svelte-idb-tx-bulk-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		const result = await currentDB.transaction('readwrite', ['users', 'posts'], async (tx) => {
			const userKeys = await tx.users.addMany([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			const postKeys = await tx.posts.addMany([
				{ title: 'P1', userId: 1, slug: 'p1' },
				{ title: 'P2', userId: 1, slug: 'p2' },
				{ title: 'P3', userId: 2, slug: 'p3' }
			]);
			const byUser = await tx.posts.where('byUser').equals(1).toArray();
			const limited = await tx.posts
				.where('byTitle')
				.between('P1', 'P3')
				.offset(1)
				.limit(1)
				.toArray();
			const count = await tx.posts.where('byUser').equals(1).count();
			await tx.posts.putMany([{ id: postKeys[0], title: 'P1!', userId: 1, slug: 'p1' }]);
			await tx.posts.deleteMany([postKeys[2]]);
			return { userKeys, postKeys, byUser, limited, count };
		});

		expect(result.userKeys).toEqual([1, 2]);
		expect(result.postKeys).toEqual([1, 2, 3]);
		expect(result.byUser.map((row) => row.title)).toEqual(['P1', 'P2']);
		expect(result.limited.map((row) => row.title)).toEqual(['P2']);
		expect(result.count).toBe(2);
		await expect(currentDB.posts.getAll()).resolves.toEqual([
			{ id: 1, title: 'P1!', userId: 1, slug: 'p1' },
			{ id: 2, title: 'P2', userId: 1, slug: 'p2' }
		]);
	});

	test('unknown store names reject with IDBNotFoundError naming the store', async () => {
		dbName = `svelte-idb-tx-unknown-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		await expect(
			currentDB.transaction(
				'readwrite',
				['users', 'ghost'] as unknown as Array<'users'>,
				async () => {}
			)
		).rejects.toMatchObject({ name: 'IDBNotFoundError', storeName: 'ghost' });
		await expect(
			currentDB.transaction('readwrite', 'missing' as unknown as 'users', async () => {})
		).rejects.toBeInstanceOf(IDBNotFoundError);
	});

	test('defers after* hooks until commit so rollbacks never report success', async () => {
		dbName = `svelte-idb-tx-hooks-${crypto.randomUUID()}`;
		const afterCalls: string[] = [];
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				users: {
					keyPath: 'id',
					hooks: {
						afterAdd: () => afterCalls.push('afterAdd'),
						afterPut: () => afterCalls.push('afterPut'),
						afterDelete: () => afterCalls.push('afterDelete')
					}
				}
			}
		});
		db = currentDB;

		await currentDB.transaction('readwrite', 'users', async (tx) => {
			await tx.users.add({ id: 1, name: 'A' });
			expect(afterCalls).toEqual([]);
		});
		expect(afterCalls).toEqual(['afterAdd']);

		await expect(
			currentDB.transaction('readwrite', 'users', async (tx) => {
				await tx.users.add({ id: 2, name: 'B' });
				await tx.users.put({ id: 1, name: 'A!' });
				throw new Error('rollback');
			})
		).rejects.toThrow(/rollback/);
		expect(afterCalls).toEqual(['afterAdd']);
		await expect(currentDB.users.getAll()).resolves.toEqual([{ id: 1, name: 'A' }]);
	});

	test('accepts a single store name and honors readonly mode', async () => {
		dbName = `svelte-idb-tx-single-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		await currentDB.users.add({ id: 1, name: 'Solo' });
		await expect(
			currentDB.transaction('readonly', 'users', async (tx) => tx.users.get(1))
		).resolves.toEqual({ id: 1, name: 'Solo' });

		await expect(
			currentDB.transaction('readonly', 'users', async (tx) => tx.users.add({ id: 2, name: 'No' }))
		).rejects.toBeInstanceOf(IDBError);
		await expect(currentDB.users.count()).resolves.toBe(1);
	});

	test('empty storeNames array throws IDBError without running the callback', async () => {
		dbName = `svelte-idb-tx-empty-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		let called = false;
		await expect(
			currentDB.transaction('readwrite', [] as unknown as Array<'users'>, async () => {
				called = true;
			})
		).rejects.toBeInstanceOf(IDBError);
		expect(called).toBe(false);
	});

	test('a callback throwing after auto-commit rejects as already committed but still notifies', async () => {
		dbName = `svelte-idb-tx-late-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		const events: ChangeEvent[] = [];
		const notifier = (currentDB as unknown as { __notifier: ChangeNotifier }).__notifier;
		const stop = notifier.subscribe('users', (event) => events.push(event));

		await expect(
			currentDB.transaction('readwrite', 'users', async (tx) => {
				await tx.users.add({ id: 1, name: 'Persisted' });
				// Non-IDB await: the transaction auto-commits during this wait.
				await new Promise((resolve) => window.setTimeout(resolve, 15));
				throw new Error('late failure');
			})
		).rejects.toThrow(/already committed/);

		await Promise.resolve();
		await Promise.resolve();
		expect(events).toEqual([{ type: 'batch' }]);
		await expect(currentDB.users.getAll()).resolves.toEqual([{ id: 1, name: 'Persisted' }]);
		stop();
	});

	test('a throwing deferred after* hook is logged and does not break commit', async () => {
		dbName = `svelte-idb-tx-hook-log-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				users: {
					keyPath: 'id',
					hooks: {
						afterAdd: () => {
							throw new Error('hook boom');
						}
					}
				}
			}
		});
		db = currentDB;

		const logged: unknown[][] = [];
		const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
			logged.push(args);
		});
		try {
			await currentDB.transaction('readwrite', 'users', async (tx) => {
				await tx.users.add({ id: 1, name: 'Kept' });
			});
		} finally {
			spy.mockRestore();
		}

		expect(logged.length).toBeGreaterThanOrEqual(1);
		expect(String(logged[0][0])).toMatch(/transaction after\* hook failed/);
		await expect(currentDB.users.getAll()).resolves.toEqual([{ id: 1, name: 'Kept' }]);
	});
});

describe('all-stores transaction overload and async deferred hooks', () => {
	let dbName = '';
	let db: { close(): Promise<void> } | undefined;

	afterEach(async () => {
		if (db) {
			await db.close();
			db = undefined;
		}
		if (dbName) {
			await deleteDatabase(dbName);
			dbName = '';
		}
	});

	test('transaction(mode, callback) scopes all schema stores and commits', async () => {
		dbName = `svelte-idb-tx-all-${crypto.randomUUID()}`;
		const currentDB = createTxDB(dbName);
		db = currentDB;

		const result = await currentDB.transaction('readwrite', async (tx) => {
			await tx.users.add({ id: 1, name: 'Alice' });
			const postId = await tx.posts.add({ title: 'Hello', userId: 1, slug: 'hello' });
			return postId;
		});

		expect(result).toBe(1);
		await expect(currentDB.users.getAll()).resolves.toEqual([{ id: 1, name: 'Alice' }]);
		await expect(currentDB.posts.count()).resolves.toBe(1);

		await expect(
			currentDB.transaction('readwrite', async (tx) => {
				await tx.users.add({ id: 2, name: 'Bob' });
				await tx.posts.add({ title: 'Doomed', userId: 2, slug: 'doomed' });
				throw new Error('rollback all');
			})
		).rejects.toThrow(/rollback all/);
		await expect(currentDB.users.count()).resolves.toBe(1);
		await expect(currentDB.posts.count()).resolves.toBe(1);
	});

	test('transaction completion awaits async deferred after* hooks', async () => {
		dbName = `svelte-idb-tx-async-after-${crypto.randomUUID()}`;
		const afterCalls: string[] = [];
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				users: {
					keyPath: 'id',
					hooks: {
						afterAdd: async (key) => {
							await Promise.resolve();
							afterCalls.push(String(key));
						}
					}
				}
			}
		});
		db = currentDB;

		await currentDB.transaction('readwrite', 'users', async (tx) => {
			await tx.users.add({ id: 1, name: 'A' });
			expect(afterCalls).toEqual([]);
		});
		expect(afterCalls).toEqual(['1']);
	});
});

describe('missing IndexedDB in a browser', () => {
	// Full SSR-strategy coverage lives in tests/node/ssr.test.ts; a real
	// browser window cannot be stubbed away, so this asserts the missing-IDB throw.
	test('createDB throws IDBError when window exists but indexedDB is missing', () => {
		vi.stubGlobal('indexedDB', undefined);
		try {
			expect(() =>
				createDB({
					name: 'svelte-idb-no-idb',
					version: 1,
					stores: { users: { keyPath: 'id' } }
				})
			).toThrow(IDBError);
			expect(() =>
				createDB({
					name: 'svelte-idb-no-idb',
					version: 1,
					stores: { users: { keyPath: 'id' } }
				})
			).toThrow(/IndexedDB is not available/);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
