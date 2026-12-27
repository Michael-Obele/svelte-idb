import { afterEach, describe, expect, test } from 'vitest';
import { deleteDatabase } from './helpers.ts';

import { createDB, type ChangeEvent } from '../../src/lib/index.ts';
import type { ChangeNotifier } from '../../src/lib/core/change-notifier.ts';

function createTabDB(name: string, crossTab?: boolean) {
	return createDB({
		name,
		version: 1,
		stores: {
			users: { keyPath: 'id' },
			posts: { keyPath: 'id', autoIncrement: true }
		},
		crossTab
	});
}

function eventsFor(db: unknown, storeName: string): ChangeEvent[] {
	const notifier = (db as { __notifier: ChangeNotifier }).__notifier;
	const events: ChangeEvent[] = [];
	notifier.subscribe(storeName, (event) => events.push(event));
	return events;
}

/** BroadcastChannel messages arrive in a later task than the local microtask flush. */
function waitForBroadcast(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 20));
}

describe('cross-tab change notifications', () => {
	const dbNames: string[] = [];
	const openDBs: Array<{ close(): Promise<void> }> = [];

	function makeTabDB(crossTab?: boolean) {
		const name = `svelte-idb-cross-tab-${crypto.randomUUID()}`;
		dbNames.push(name);
		const currentDB = createTabDB(name, crossTab);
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

	test('a mutation in instance A notifies instance B on the same channel without re-broadcasting', async () => {
		const name = `svelte-idb-cross-tab-${crypto.randomUUID()}`;
		dbNames.push(name);
		const a = createTabDB(name, true);
		const b = createTabDB(name, true);
		openDBs.push(a, b);

		const aUserEvents = eventsFor(a, 'users');
		const bUserEvents = eventsFor(b, 'users');
		const bPostEvents = eventsFor(b, 'posts');

		const aPostEvents = eventsFor(a, 'posts');
		await a.users.add({ id: 1, name: 'Alice' });
		await waitForBroadcast();

		expect(aUserEvents).toEqual([{ type: 'batch' }]);
		expect(bUserEvents).toEqual([{ type: 'batch' }]);
		expect(bPostEvents).toEqual([]);

		await b.posts.add({ title: 'From B' });
		await waitForBroadcast();

		expect(bPostEvents).toEqual([{ type: 'batch' }]);
		expect(aPostEvents).toEqual([{ type: 'batch' }]);
	});

	test('a crossTab:false instance does not broadcast or receive', async () => {
		const name = `svelte-idb-cross-tab-off-${crypto.randomUUID()}`;
		dbNames.push(name);
		const a = createTabDB(name, true);
		const b = createTabDB(name, false);
		openDBs.push(a, b);

		const aEvents = eventsFor(a, 'users');
		const bEvents = eventsFor(b, 'users');

		await a.users.add({ id: 1, name: 'From A' });
		await waitForBroadcast();
		expect(aEvents).toEqual([{ type: 'batch' }]);
		expect(bEvents).toEqual([]);

		await b.users.add({ id: 2, name: 'From B' });
		await waitForBroadcast();
		expect(bEvents).toEqual([{ type: 'batch' }]);
		expect(aEvents).toEqual([{ type: 'batch' }]);
	});
});
