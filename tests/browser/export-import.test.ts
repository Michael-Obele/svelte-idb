import { afterEach, describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB } from '../../src/lib/index.ts';

function createDataDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			users: { keyPath: 'id', indexes: { byEmail: { keyPath: 'email', unique: true } } },
			posts: { keyPath: 'id', autoIncrement: true, indexes: { byUser: { keyPath: 'userId' } } }
		}
	});
}

describe('export and import', () => {
	const dbNames: string[] = [];
	const openDBs: Array<{ close(): Promise<void> }> = [];

	function makeDB(): ReturnType<typeof createDataDB> {
		const name = `svelte-idb-export-import-${crypto.randomUUID()}`;
		dbNames.push(name);
		const currentDB = createDataDB(name);
		openDBs.push(currentDB);
		return currentDB;
	}

	afterEach(async () => {
		while (openDBs.length > 0) {
			await openDBs.pop()!.close();
		}
		while (dbNames.length > 0) {
			await deleteDatabase(dbNames.pop()!);
		}
	});

	test('export and import round-trip into a fresh database', async () => {
		const source = makeDB();
		await source.users.addMany([
			{ id: 1, name: 'Alice' },
			{ id: 2, name: 'Bob' }
		]);
		await source.posts.addMany([
			{ title: 'First', userId: 1 },
			{ title: 'Second', userId: 2 }
		]);

		const snapshot = await source.export();
		expect(snapshot).toEqual({
			users: [
				{ id: 1, name: 'Alice' },
				{ id: 2, name: 'Bob' }
			],
			posts: [
				{ id: 1, title: 'First', userId: 1 },
				{ id: 2, title: 'Second', userId: 2 }
			]
		});

		const target = makeDB();
		await target.import(snapshot);
		await expect(target.export()).resolves.toEqual(snapshot);
	});

	test('merge=false clears each store first while the default merges', async () => {
		const source = makeDB();
		await source.users.add({ id: 1, name: 'Imported' });
		const snapshot = await source.export();

		const target = makeDB();
		await target.users.add({ id: 99, name: 'Existing' });

		await target.import(snapshot);
		await expect(target.users.getAll()).resolves.toEqual([
			{ id: 1, name: 'Imported' },
			{ id: 99, name: 'Existing' }
		]);

		await target.import(snapshot, { merge: false });
		await expect(target.users.getAll()).resolves.toEqual([{ id: 1, name: 'Imported' }]);
	});

	test('merge=false failure leaves that store untouched (clear+put is atomic)', async () => {
		const target = makeDB();
		await target.users.add({ id: 1, name: 'Keep', email: 'keep@example.com' });

		await expect(
			target.import(
				{
					users: [
						{ id: 2, name: 'One', email: 'dup@example.com' },
						{ id: 3, name: 'Two', email: 'dup@example.com' }
					]
				},
				{ merge: false }
			)
		).rejects.toBeInstanceOf(Error);

		await expect(target.users.getAll()).resolves.toEqual([
			{ id: 1, name: 'Keep', email: 'keep@example.com' }
		]);
	});

	test("ignores '__proto__' and 'constructor' payload keys", async () => {
		const target = makeDB();
		const payload = JSON.parse(
			'{"__proto__":[{"id":9,"polluted":true}],"constructor":[{"id":10}],"users":[{"id":5,"name":"Safe"}]}'
		) as Record<string, unknown[]>;

		await target.import(payload);

		await expect(target.users.getAll()).resolves.toEqual([{ id: 5, name: 'Safe' }]);
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
	});

	test('ignores stores in the payload that are not in the schema', async () => {
		const target = makeDB();
		await target.users.add({ id: 1, name: 'Keep' });

		await target.import({
			users: [{ id: 2, name: 'Added' }],
			ghost: [{ id: 1, secret: 'ignored' }]
		});

		await expect(target.users.getAll()).resolves.toEqual([
			{ id: 1, name: 'Keep' },
			{ id: 2, name: 'Added' }
		]);
		await expect(target.posts.count()).resolves.toBe(0);
	});

	test('import is atomic across stores in both merge modes (bad second store leaves first untouched)', async () => {
		const badUsers = [
			{ id: 2, name: 'One', email: 'dup@example.com' },
			{ id: 3, name: 'Two', email: 'dup@example.com' }
		];

		// merge=true: the posts write must roll back with the failing users write.
		const mergeTarget = makeDB();
		await mergeTarget.posts.add({ title: 'Keep', userId: 1 });
		await expect(
			mergeTarget.import({
				posts: [{ title: 'New post', userId: 1 }],
				users: badUsers
			})
		).rejects.toBeInstanceOf(Error);
		await expect(mergeTarget.posts.getAll()).resolves.toMatchObject([{ title: 'Keep', userId: 1 }]);

		// merge=false: posts must not be cleared/replaced either.
		const clearTarget = makeDB();
		await clearTarget.posts.add({ title: 'Keep', userId: 1 });
		await expect(
			clearTarget.import(
				{
					posts: [{ title: 'New post', userId: 1 }],
					users: badUsers
				},
				{ merge: false }
			)
		).rejects.toBeInstanceOf(Error);
		await expect(clearTarget.posts.getAll()).resolves.toMatchObject([{ title: 'Keep', userId: 1 }]);

		// Empty payload is a no-op.
		await expect(clearTarget.import({})).resolves.toBeUndefined();
		await expect(clearTarget.import({ ghost: [{ id: 1 }] })).resolves.toBeUndefined();
	});
});
