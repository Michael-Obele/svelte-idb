import { afterEach, describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB, type ChangeEvent, IDBConstraintError, IDBError } from '../../src/lib/index.ts';
import type { ChangeNotifier } from '../../src/lib/core/change-notifier.ts';

function createBulkDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			todos: {
				keyPath: 'id',
				autoIncrement: true,
				indexes: {
					byCode: { keyPath: 'code', unique: true }
				}
			}
		}
	});
}

function createHooksDB(name: string, throwInBeforeAdd = false) {
	return createDB({
		name,
		version: 1,
		stores: {
			items: {
				keyPath: 'id',
				autoIncrement: true,
				hooks: {
					beforeAdd: (value) => {
						if (throwInBeforeAdd) throw new Error('blocked by hook');
						return { ...value, label: String(value.label).toUpperCase() };
					},
					afterAdd: () => {},
					beforePut: (value) => ({ ...value, label: String(value.label).toUpperCase() }),
					afterPut: () => {},
					beforeDelete: () => {},
					afterDelete: () => {}
				}
			}
		}
	});
}

function createQueryDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			users: {
				keyPath: 'id',
				autoIncrement: true,
				indexes: {
					byAge: { keyPath: 'age' }
				}
			}
		}
	});
}

describe('bulk operations, hooks, and query limit/offset', () => {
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

	test('addMany returns keys in input order and putMany/deleteMany mutate atomically', async () => {
		dbName = `svelte-idb-bulk-${crypto.randomUUID()}`;
		const currentDB = createBulkDB(dbName);
		db = currentDB;

		await expect(currentDB.todos.addMany([])).resolves.toEqual([]);
		await expect(currentDB.todos.putMany([])).resolves.toEqual([]);
		await expect(currentDB.todos.deleteMany([])).resolves.toBeUndefined();

		const keys = await currentDB.todos.addMany([
			{ text: 'One', code: 'A' },
			{ text: 'Two', code: 'B' }
		]);
		expect(keys).toEqual([1, 2]);

		const updatedKeys = await currentDB.todos.putMany([
			{ id: 1, text: 'One!', code: 'A' },
			{ text: 'Three', code: 'C' }
		]);
		expect(updatedKeys).toEqual([1, 3]);
		await expect(currentDB.todos.getAll()).resolves.toEqual([
			{ id: 1, text: 'One!', code: 'A' },
			{ id: 2, text: 'Two', code: 'B' },
			{ id: 3, text: 'Three', code: 'C' }
		]);

		await currentDB.todos.deleteMany([keys[1], updatedKeys[1]]);
		await expect(currentDB.todos.getAll()).resolves.toEqual([{ id: 1, text: 'One!', code: 'A' }]);

		// Empty bulk inputs must not open a transaction.
		await currentDB.close();
		await expect(currentDB.todos.addMany([])).resolves.toEqual([]);
		await expect(currentDB.todos.putMany([])).resolves.toEqual([]);
		await expect(currentDB.todos.deleteMany([])).resolves.toBeUndefined();
	});

	test('addMany rolls back the whole batch on a duplicate or unique index failure', async () => {
		dbName = `svelte-idb-bulk-rollback-${crypto.randomUUID()}`;
		const currentDB = createBulkDB(dbName);
		db = currentDB;

		await expect(
			currentDB.todos.addMany([
				{ text: 'First', code: 'A' },
				{ text: 'Duplicate', code: 'A' }
			])
		).rejects.toBeInstanceOf(IDBConstraintError);

		await expect(currentDB.todos.getAll()).resolves.toEqual([]);
		await expect(currentDB.todos.count()).resolves.toBe(0);

		await currentDB.todos.add({ text: 'Existing', code: 'A' });
		await expect(
			currentDB.todos.addMany([
				{ text: 'Before conflict', code: 'B' },
				{ id: 1, text: 'Primary key conflict', code: 'C' }
			])
		).rejects.toBeInstanceOf(IDBConstraintError);

		await expect(currentDB.todos.getAll()).resolves.toEqual([
			{ id: 1, text: 'Existing', code: 'A' }
		]);
	});

	test('bulk operations notify once with a batch event after commit', async () => {
		dbName = `svelte-idb-bulk-notify-${crypto.randomUUID()}`;
		const currentDB = createBulkDB(dbName);
		db = currentDB;

		const events: ChangeEvent[] = [];
		const notifier = (currentDB as unknown as { __notifier: ChangeNotifier }).__notifier;
		const stop = notifier.subscribe('todos', (event: ChangeEvent) => events.push(event));

		await currentDB.todos.addMany([
			{ text: 'One', code: 'A' },
			{ text: 'Two', code: 'B' }
		]);
		await Promise.resolve();
		expect(events).toEqual([{ type: 'batch' }]);

		await currentDB.todos.deleteMany([1, 2]);
		await Promise.resolve();
		expect(events).toEqual([{ type: 'batch' }, { type: 'batch' }]);
		stop();
	});

	test('hooks transform stored values, observe keys, and can abort before writing', async () => {
		dbName = `svelte-idb-hooks-${crypto.randomUUID()}`;
		const afterAddCalls: Array<{ key: IDBValidKey; value: Record<string, unknown> }> = [];
		const afterPutCalls: Array<{ key: IDBValidKey; value: Record<string, unknown> }> = [];
		const deletedKeys: IDBValidKey[] = [];

		const hookedDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						beforeAdd: (value) => ({ ...value, label: String(value.label).toUpperCase() }),
						afterAdd: (key, value) => afterAddCalls.push({ key, value }),
						beforePut: (value) => ({ ...value, label: String(value.label).toUpperCase() }),
						afterPut: (key, value) => afterPutCalls.push({ key, value }),
						beforeDelete: (key) => deletedKeys.push(key),
						afterDelete: (key) => deletedKeys.push(key)
					}
				}
			}
		});
		db = hookedDB;

		const key = await hookedDB.items.add({ label: 'alpha' });
		expect(key).toBe(1);
		await expect(hookedDB.items.get(key)).resolves.toEqual({ id: 1, label: 'ALPHA' });
		expect(afterAddCalls).toEqual([{ key: 1, value: { label: 'ALPHA' } }]);

		await hookedDB.items.put({ id: key, label: 'beta' });
		await expect(hookedDB.items.get(key)).resolves.toEqual({ id: 1, label: 'BETA' });
		expect(afterPutCalls).toEqual([{ key: 1, value: { id: 1, label: 'BETA' } }]);

		const bulkKeys = await hookedDB.items.addMany([{ label: 'gamma' }, { label: 'delta' }]);
		expect(bulkKeys).toEqual([2, 3]);
		await expect(hookedDB.items.get(3)).resolves.toEqual({ id: 3, label: 'DELTA' });
		expect(afterAddCalls.slice(1)).toEqual([
			{ key: 2, value: { label: 'GAMMA' } },
			{ key: 3, value: { label: 'DELTA' } }
		]);

		await hookedDB.items.delete(key);
		expect(deletedKeys).toEqual([1, 1]);
	});

	test('unbound bulk after* hooks are deferred to commit and dropped on abort', async () => {
		dbName = `svelte-idb-bulk-defer-${crypto.randomUUID()}`;
		const afterCalls: string[] = [];
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					indexes: { byCode: { keyPath: 'code', unique: true } },
					hooks: {
						afterAdd: (key) => afterCalls.push(String(key))
					}
				}
			}
		});
		db = currentDB;

		await currentDB.items.addMany([{ code: 'A' }, { code: 'B' }]);
		expect(afterCalls).toEqual(['1', '2']);

		await expect(currentDB.items.addMany([{ code: 'C' }, { code: 'C' }])).rejects.toBeInstanceOf(
			IDBConstraintError
		);
		// The aborted batch must not fire business hooks for rolled-back rows.
		expect(afterCalls).toEqual(['1', '2']);
		await expect(currentDB.items.count()).resolves.toBe(2);
	});

	test('a throwing after* hook on a single unbound write aborts the write', async () => {
		dbName = `svelte-idb-single-hook-abort-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						afterAdd: () => {
							throw new Error('afterAdd boom');
						}
					}
				}
			}
		});
		db = currentDB;

		await expect(currentDB.items.add({ label: 'doomed' })).rejects.toThrow(/afterAdd boom/);
		await expect(currentDB.items.count()).resolves.toBe(0);
	});

	test('a bound bulk error aborts the whole transaction scope', async () => {
		dbName = `svelte-idb-bound-bulk-abort-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					indexes: { byCode: { keyPath: 'code', unique: true } }
				}
			}
		});
		db = currentDB;

		await expect(
			currentDB.transaction('readwrite', 'items', async (tx) => {
				await tx.items.add({ code: 'EARLY' });
				try {
					await tx.items.addMany([{ code: 'A' }, { code: 'A' }]);
				} catch {
					// Swallowed on purpose: the bulk abort must still doom the tx.
				}
				return 'swallowed';
			})
		).rejects.toBeInstanceOf(IDBError);
		await expect(currentDB.items.count()).resolves.toBe(0);
	});

	test('a sync-throwing before* hook in a bound bulk aborts the transaction scope', async () => {
		dbName = `svelte-idb-bound-bulk-throw-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						beforeAdd: (value) => {
							if (value.label === 'bad') throw new Error('sync hook throw');
							return value;
						}
					}
				}
			}
		});
		db = currentDB;

		await expect(
			currentDB.transaction('readwrite', 'items', async (tx) => {
				await tx.items.add({ label: 'early' });
				try {
					await tx.items.addMany([{ label: 'ok' }, { label: 'bad' }]);
				} catch {
					// Swallowed: the abort must still roll back the early write.
				}
				return 'swallowed';
			})
		).rejects.toBeInstanceOf(IDBError);
		await expect(currentDB.items.count()).resolves.toBe(0);
	});

	test('a throwing beforeAdd hook prevents the write and wraps the error', async () => {
		dbName = `svelte-idb-hooks-throw-${crypto.randomUUID()}`;
		const currentDB = createHooksDB(dbName, true);
		db = currentDB;

		await expect(currentDB.items.add({ label: 'blocked' })).rejects.toThrow(IDBError);
		await expect(currentDB.items.add({ label: 'blocked' })).rejects.toThrow(/blocked by hook/);
		await expect(currentDB.items.addMany([{ label: 'ok' }, { label: 'blocked' }])).rejects.toThrow(
			/blocked by hook/
		);
		await expect(currentDB.items.count()).resolves.toBe(0);
	});

	test('limit and offset constrain toArray and first, while count ignores them', async () => {
		dbName = `svelte-idb-limit-offset-${crypto.randomUUID()}`;
		const currentDB = createQueryDB(dbName);
		db = currentDB;

		await currentDB.users.addMany([
			{ name: 'D', age: 40 },
			{ name: 'A', age: 20 },
			{ name: 'E', age: 50 },
			{ name: 'B', age: 30 },
			{ name: 'C', age: 30 }
		]);

		const names = (rows: Record<string, unknown>[]) => rows.map((row) => String(row.name));

		expect(names(await currentDB.users.where('byAge').toArray())).toEqual([
			'A',
			'B',
			'C',
			'D',
			'E'
		]);
		expect(names(await currentDB.users.where('byAge').limit(2).toArray())).toEqual(['A', 'B']);
		expect(names(await currentDB.users.where('byAge').offset(2).toArray())).toEqual([
			'C',
			'D',
			'E'
		]);
		expect(names(await currentDB.users.where('byAge').offset(1).limit(2).toArray())).toEqual([
			'B',
			'C'
		]);
		expect(
			names(await currentDB.users.where('byAge').aboveOrEqual(30).offset(1).limit(1).toArray())
		).toEqual(['C']);
		expect(names(await currentDB.users.where('byAge').offset(0).limit(0).toArray())).toEqual([]);

		await expect(currentDB.users.where('byAge').offset(2).first()).resolves.toMatchObject({
			name: 'C',
			age: 30
		});
		await expect(currentDB.users.where('byAge').limit(1).first()).resolves.toMatchObject({
			name: 'A',
			age: 20
		});
		await expect(currentDB.users.where('byAge').offset(10).first()).resolves.toBeUndefined();

		await expect(currentDB.users.where('byAge').offset(1).limit(2).count()).resolves.toBe(5);
		await expect(
			currentDB.users.where('byAge').aboveOrEqual(30).offset(1).limit(1).count()
		).resolves.toBe(4);
	});

	test('limit and offset reject invalid values with RangeError and survive clone()', async () => {
		dbName = `svelte-idb-limit-validate-${crypto.randomUUID()}`;
		const currentDB = createQueryDB(dbName);
		db = currentDB;

		await currentDB.users.addMany([
			{ name: 'A', age: 20 },
			{ name: 'B', age: 30 }
		]);

		expect(() => currentDB.users.where('byAge').limit(-1)).toThrow(RangeError);
		expect(() => currentDB.users.where('byAge').offset(1.5)).toThrow(RangeError);
		expect(() => currentDB.users.where('byAge').limit(Infinity)).toThrow(RangeError);
		expect(() => currentDB.users.where('byAge').offset(NaN)).toThrow(RangeError);

		await expect(
			currentDB.users.where('byAge').limit(1).offset(1).aboveOrEqual(20).toArray()
		).resolves.toMatchObject([{ name: 'B', age: 30 }]);
	});

	test('async beforeAdd transforms values (single and bulk) and async failures prevent writes', async () => {
		dbName = `svelte-idb-async-hooks-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						beforeAdd: async (value) => {
							await Promise.resolve();
							if (value.label === 'bad') throw new Error('async blocked');
							return { ...value, label: String(value.label).toUpperCase() };
						}
					}
				}
			}
		});
		db = currentDB;

		const key = await currentDB.items.add({ label: 'alpha' });
		await expect(currentDB.items.get(key)).resolves.toEqual({ id: key, label: 'ALPHA' });

		await currentDB.items.addMany([{ label: 'beta' }, { label: 'gamma' }]);
		await expect(currentDB.items.getAll()).resolves.toMatchObject([
			{ label: 'ALPHA' },
			{ label: 'BETA' },
			{ label: 'GAMMA' }
		]);

		await expect(currentDB.items.add({ label: 'bad' })).rejects.toThrow(/async blocked/);
		await expect(currentDB.items.addMany([{ label: 'ok' }, { label: 'bad' }])).rejects.toThrow(
			/async blocked/
		);
		await expect(currentDB.items.count()).resolves.toBe(3);
	});

	test('a rejecting async afterAdd on an unbound write aborts it', async () => {
		dbName = `svelte-idb-async-after-${crypto.randomUUID()}`;
		const currentDB = createDB({
			name: dbName,
			version: 1,
			stores: {
				items: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						afterAdd: async () => {
							await Promise.resolve();
							throw new Error('async after boom');
						}
					}
				}
			}
		});
		db = currentDB;

		await expect(currentDB.items.add({ label: 'doomed' })).rejects.toThrow(/async after boom/);
		await expect(currentDB.items.count()).resolves.toBe(0);
	});

	test('globalHooks apply to every store and per-store hooks override per hook name', async () => {
		dbName = `svelte-idb-global-hooks-${crypto.randomUUID()}`;
		const afterCalls: string[] = [];
		const currentDB = createDB({
			name: dbName,
			version: 1,
			globalHooks: {
				beforeAdd: (value) => ({ ...value, tag: 'global' }),
				afterAdd: (key) => {
					afterCalls.push(`global:${String(key)}`);
				}
			},
			stores: {
				alpha: { keyPath: 'id', autoIncrement: true },
				beta: {
					keyPath: 'id',
					autoIncrement: true,
					hooks: {
						// Overrides only beforeAdd; the global afterAdd still applies.
						beforeAdd: (value) => ({ ...value, tag: 'per-store' })
					}
				}
			}
		});
		db = currentDB;

		await currentDB.alpha.add({ name: 'a' });
		await currentDB.beta.add({ name: 'b' });

		await expect(currentDB.alpha.getAll()).resolves.toMatchObject([{ tag: 'global' }]);
		await expect(currentDB.beta.getAll()).resolves.toMatchObject([{ tag: 'per-store' }]);
		expect(afterCalls).toEqual(['global:1', 'global:1']);
	});
});
