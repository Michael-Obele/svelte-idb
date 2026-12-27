import { afterEach, describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB } from '../../src/lib/index.ts';

function createSmokeDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			todos: {
				keyPath: 'id',
				autoIncrement: true
			}
		}
	});
}

describe('createDB browser smoke test', () => {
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

	test('opens IndexedDB and performs a basic read/write cycle', async () => {
		dbName = `svelte-idb-browser-smoke-${crypto.randomUUID()}`;
		const smokeDB = createSmokeDB(dbName);
		db = smokeDB;

		expect(indexedDB).toBeDefined();

		const key = await smokeDB.todos.add({ text: 'Ship tests', done: false });
		expect(key).toBe(1);

		const record = await smokeDB.todos.get(key);
		expect(record).toEqual({ id: 1, text: 'Ship tests', done: false });

		const count = await smokeDB.todos.count();
		expect(count).toBe(1);
	});

	test('recreates an index whose unique flag changed on upgrade', async () => {
		dbName = `svelte-idb-schema-upgrade-${crypto.randomUUID()}`;

		const v1 = createDB({
			name: dbName,
			version: 1,
			stores: {
				users: {
					keyPath: 'id',
					autoIncrement: true,
					indexes: { byEmail: { keyPath: 'email', unique: false } }
				}
			}
		});
		db = v1;
		await v1.users.add({ email: 'dup@example.com' });
		await v1.users.add({ email: 'dup@example.com' });
		await expect(v1.users.count()).resolves.toBe(2);
		await v1.users.clear();
		await v1.close();
		db = undefined;

		const v2 = createDB({
			name: dbName,
			version: 2,
			stores: {
				users: {
					keyPath: 'id',
					autoIncrement: true,
					indexes: { byEmail: { keyPath: 'email', unique: true } }
				}
			}
		});
		db = v2;

		const raw = await v2.getRawDB();
		expect(raw.transaction('users').objectStore('users').index('byEmail').unique).toBe(true);

		await v2.users.add({ email: 'one@example.com' });
		await expect(v2.users.add({ email: 'one@example.com' })).rejects.toBeInstanceOf(Error);
		await expect(v2.users.count()).resolves.toBe(1);
	});
});
