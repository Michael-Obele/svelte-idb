import { afterEach, describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB, IDBError } from '../../src/lib/index.ts';
import { createReactiveDB } from '../../src/lib/svelte/index.ts';
import type { ILiveQuery } from '../../src/lib/core/types.ts';

function createPipelineDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			users: {
				keyPath: 'id',
				autoIncrement: true,
				indexes: {
					byAge: { keyPath: 'age' },
					byStatus: { keyPath: 'status' }
				}
			}
		}
	});
}

async function seedUsers(db: ReturnType<typeof createPipelineDB>): Promise<void> {
	await db.users.addMany([
		{ name: 'Ada', age: 30, status: 'active', score: 3 },
		{ name: 'Grace', age: 40, status: 'active', score: 1 },
		{ name: 'Linus', age: 30, status: 'inactive' },
		{ name: 'Margaret', age: 50, status: 'active', score: 2 },
		{ name: 'Alan', age: 20, status: 'inactive' }
	]);
}

const names = (rows: Record<string, unknown>[]) => rows.map((row) => String(row.name));

class Person {
	name?: string;
	age?: number;

	// Revival must never call the constructor.
	constructor() {
		throw new Error('entity constructor must not be called');
	}

	greet(): string {
		return `hi ${this.name}`;
	}
}

function createEntityDB(name: string) {
	return createDB({
		name,
		version: 1,
		stores: {
			people: {
				keyPath: 'id',
				autoIncrement: true,
				entityClass: Person,
				indexes: { byAge: { keyPath: 'age' } }
			}
		}
	});
}

describe('collection pipeline', () => {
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

	test('anyOf unions equals per value and range methods clear it (and vice versa)', async () => {
		dbName = `svelte-idb-pipeline-anyof-${crypto.randomUUID()}`;
		const currentDB = createPipelineDB(dbName);
		db = currentDB;
		await seedUsers(currentDB);

		// Merged results are sorted by primary key.
		expect(names(await currentDB.users.where('byAge').anyOf([20, 30]).toArray())).toEqual([
			'Ada',
			'Linus',
			'Alan'
		]);
		expect(names(await currentDB.users.where('byAge').anyOf([20]).equals(30).toArray())).toEqual([
			'Ada',
			'Linus'
		]);
		expect(names(await currentDB.users.where('byAge').equals(50).anyOf([20]).toArray())).toEqual([
			'Alan'
		]);
		await expect(currentDB.users.where('byAge').anyOf([]).toArray()).resolves.toEqual([]);
		await expect(currentDB.users.where('byAge').anyOf([20, 50]).count()).resolves.toBe(2);
	});

	test('or() unions ranges, validates store/index, and rejects pipeline builders', async () => {
		dbName = `svelte-idb-pipeline-or-${crypto.randomUUID()}`;
		const currentDB = createPipelineDB(dbName);
		db = currentDB;
		await seedUsers(currentDB);

		expect(
			names(
				await currentDB.users
					.where('byAge')
					.equals(20)
					.or(currentDB.users.where('byAge').equals(50))
					.toArray()
			)
		).toEqual(['Margaret', 'Alan']);
		expect(
			names(
				await currentDB.users
					.where('byAge')
					.below(30)
					.or(currentDB.users.where('byAge').aboveOrEqual(50))
					.toArray()
			)
		).toEqual(['Margaret', 'Alan']);

		expect(() =>
			currentDB.users
				.where('byAge')
				.equals(20)
				.or(currentDB.users.where('byStatus').equals('active'))
		).toThrow(IDBError);
		expect(() =>
			currentDB.users
				.where('byAge')
				.equals(20)
				.or(
					currentDB.users
						.where('byAge')
						.equals(50)
						.filter((user) => user.status === 'active')
				)
		).toThrow(IDBError);
	});

	test('filter, distinct, orderBy and reverse compose in the pipeline', async () => {
		dbName = `svelte-idb-pipeline-ops-${crypto.randomUUID()}`;
		const currentDB = createPipelineDB(dbName);
		db = currentDB;
		await seedUsers(currentDB);

		expect(
			names(
				await currentDB.users
					.where('byAge')
					.aboveOrEqual(30)
					.filter((user) => user.status === 'active')
					.toArray()
			)
		).toEqual(['Ada', 'Grace', 'Margaret']);

		// Distinct by index key (age), first wins in primary-key order.
		expect(
			names(await currentDB.users.where('byAge').aboveOrEqual(20).distinct().toArray())
		).toEqual(['Ada', 'Grace', 'Margaret', 'Alan']);

		expect(names(await currentDB.users.where('byAge').orderBy('name').toArray())).toEqual([
			'Ada',
			'Alan',
			'Grace',
			'Linus',
			'Margaret'
		]);
		expect(names(await currentDB.users.where('byAge').orderBy('name').reverse().toArray())).toEqual(
			['Margaret', 'Linus', 'Grace', 'Alan', 'Ada']
		);

		// orderBy puts undefined last ascending, stable by prior order.
		expect(names(await currentDB.users.where('byAge').orderBy('score').toArray())).toEqual([
			'Grace',
			'Margaret',
			'Ada',
			'Linus',
			'Alan'
		]);

		// Compound: filter + orderBy + offset + limit.
		expect(
			names(
				await currentDB.users
					.where('byAge')
					.filter((user) => user.status === 'active')
					.orderBy('name')
					.offset(1)
					.limit(1)
					.toArray()
			)
		).toEqual(['Grace']);

		await expect(
			currentDB.users.where('byAge').orderBy('name').reverse().limit(1).first()
		).resolves.toMatchObject({ name: 'Margaret' });
	});

	test('count() with filter+distinct ignores limit, offset and orderBy', async () => {
		dbName = `svelte-idb-pipeline-count-${crypto.randomUUID()}`;
		const currentDB = createPipelineDB(dbName);
		db = currentDB;
		await seedUsers(currentDB);

		await expect(
			currentDB.users
				.where('byAge')
				.aboveOrEqual(20)
				.filter((user) => user.status === 'active')
				.distinct()
				.orderBy('name')
				.limit(1)
				.offset(2)
				.count()
		).resolves.toBe(3);
	});

	test('reactive liveWhere with filter+orderBy reacts to mutations', async () => {
		dbName = `svelte-idb-pipeline-reactive-${crypto.randomUUID()}`;
		const reactiveDB = createReactiveDB({
			name: dbName,
			version: 1,
			stores: {
				users: {
					keyPath: 'id',
					autoIncrement: true,
					indexes: { byAge: { keyPath: 'age' } }
				}
			}
		});
		db = reactiveDB;

		await reactiveDB.users.addMany([
			{ name: 'Ada', age: 30, status: 'active' },
			{ name: 'Grace', age: 40, status: 'inactive' },
			{ name: 'Linus', age: 30, status: 'active' }
		]);

		const live = reactiveDB.users
			.liveWhere('byAge')
			.aboveOrEqual(20)
			.filter((user) => user.status === 'active')
			.orderBy('name')
			.toArray();
		await expect.poll(() => live.loading).toBe(false);
		expect(names(live.current as Record<string, unknown>[])).toEqual(['Ada', 'Linus']);

		await reactiveDB.users.add({ name: 'Alan', age: 25, status: 'active' });
		await expect
			.poll(() => names(live.current as Record<string, unknown>[]))
			.toEqual(['Ada', 'Alan', 'Linus']);

		live.destroy();
	});

	test('entityClass revives records on get, getAll, where and liveAll', async () => {
		dbName = `svelte-idb-entity-${crypto.randomUUID()}`;
		const currentDB = createEntityDB(dbName);
		db = currentDB;

		const key = await currentDB.people.add({ name: 'Ada', age: 30 });
		await currentDB.people.add({ name: 'Grace', age: 40 });

		const one = await currentDB.people.get(key);
		expect(one).toBeInstanceOf(Person);
		expect((one as unknown as Person).greet()).toBe('hi Ada');

		const all = await currentDB.people.getAll();
		expect(all).toHaveLength(2);
		expect(all[0]).toBeInstanceOf(Person);
		expect((all[1] as unknown as Person).greet()).toBe('hi Grace');

		const queried = await currentDB.people.where('byAge').equals(40).toArray();
		expect(queried).toHaveLength(1);
		expect(queried[0]).toBeInstanceOf(Person);
		expect((queried[0] as unknown as Person).greet()).toBe('hi Grace');

		const fromIndex = await currentDB.people.getAllFromIndex('byAge', 30);
		expect(fromIndex[0]).toBeInstanceOf(Person);

		// liveAll through a reactive database over the same schema shape.
		const reactiveName = `svelte-idb-entity-live-${crypto.randomUUID()}`;
		const reactiveDB = createReactiveDB({
			name: reactiveName,
			version: 1,
			stores: {
				people: {
					keyPath: 'id',
					autoIncrement: true,
					entityClass: Person,
					indexes: { byAge: { keyPath: 'age' } }
				}
			}
		});
		try {
			await reactiveDB.people.add({ name: 'Linus', age: 50 });
			const live: ILiveQuery<unknown[]> = reactiveDB.people.liveAll();
			await expect.poll(() => live.loading).toBe(false);
			expect(live.current[0]).toBeInstanceOf(Person);
			expect((live.current[0] as Person).greet()).toBe('hi Linus');
			live.destroy();
		} finally {
			await reactiveDB.close();
			await deleteDatabase(reactiveName);
		}
	});
});
