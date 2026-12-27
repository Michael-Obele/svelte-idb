<div align="center">
  <img src="./static/favicon-database.svg" width="128" height="128" alt="svelte-idb logo" />
  <h1>svelte-idb</h1>
  <p><strong>Zero-dependency, SSR-safe, Svelte 5 runes-native IndexedDB wrapper</strong></p>

  <p>
    <a href="https://www.npmjs.com/package/svelte-idb">
      <img src="https://img.shields.io/npm/v/svelte-idb?style=flat-square&color=ff3e00&label=npm" alt="npm version" />
    </a>
    <!-- <a href="https://bundlephobia.com/package/svelte-idb">
      <img src="https://img.shields.io/bundlephobia/minzip/svelte-idb?style=flat-square&color=33b5e5&label=minzipped" alt="bundle size" />
    </a> -->
    <a href="https://www.npmjs.com/package/svelte-idb">
      <img src="https://img.shields.io/npm/dm/svelte-idb?style=flat-square&color=cb3837&label=downloads" alt="downloads" />
    </a>
    <a href="https://github.com/Michael-Obele/svelte-idb">
      <img src="https://img.shields.io/github/stars/Michael-Obele/svelte-idb?style=flat-square&color=ffd700" alt="github stars" />
    </a>
    <a href="https://svelte.dev">
      <img src="https://img.shields.io/badge/svelte-%5E5.0.0-ff3e00?style=flat-square&logo=svelte" alt="svelte compatibility" />
    </a>
    <a href="https://github.com/Michael-Obele/svelte-idb/blob/master/LICENSE">
      <img src="https://img.shields.io/github/license/Michael-Obele/svelte-idb?style=flat-square&color=purple" alt="license" />
    </a>
  </p>
</div>

<br />

`svelte-idb` bridges the gap between the imperative, asynchronous nature of IndexedDB and the synchronous, declarative world of Svelte 5. It provides a frictionless developer experience with fully typed schemas and automatic UI updates powered by `$state` runes.

## ✨ Features

- **⚡️ Svelte 5 Runes Native:** Built from the ground up using `$state` and `$derived` for seamless, glitch-free reactivity.
- **🛡️ SSR Safe By Design:** Safely use it in SvelteKit SSR environments. Automatically no-ops or uses safe defaults on the server.
- **🎈 Tiny & Zero-Dependency:** Less than 2KB minzipped. No external libraries, just pure modern browser APIs.
- **🏷️ First-Class TypeScript:** Define your schema once and enjoy type-safe queries, stores, and autocomplete everywhere.
- **🔄 Automatic Live Queries:** Mutations (`add`, `put`, `delete`, `clear`, and bulk ops) automatically trigger microtask-batched reactivity for optimal performance.
- **🗂️ Indexed Query Builder:** Query secondary indexes with `where(index).equals(value)`, range operators, `anyOf()`, `or()`, `filter()`, `distinct()`, `orderBy()`, `limit()`, and `offset()`.
- **📡 Reactive Indexed Queries:** Use `liveWhere(index)` for index filters that update your UI as data changes.
- **🔒 Transactions:** Multi-store atomic operations with automatic rollback on errors.
- **📦 Bulk Operations:** `addMany`, `putMany`, and `deleteMany` run in one all-or-nothing transaction and return keys in input order.
- **🪝 Store Hooks:** Synchronous `before*` and `after*` callbacks for add, put, and delete.
- **🌐 Cross-Tab Sync:** Broadcast change notifications across same-origin tabs with `BroadcastChannel`.
- **💾 Export & Import:** Read all stores into plain objects and restore them with merge or replace semantics.
- **🧩 Dual Exports:** Clean separation between core logic and Svelte-specific reactive hooks.

---

## 📦 Installation

```bash
bun add svelte-idb
# or
npm install svelte-idb
# or
pnpm add svelte-idb
```

## 🚀 Quick Start

For detailed step-by-step guides and examples, visit the [documentation site](https://idb.svelte-apps.me/docs/quick-start).

### 1. Define your Database

Use `createReactiveDB` to define your schema, stores, and configuration. Do this in a shared file like `src/lib/db.ts`.

```typescript
// src/lib/db.ts
import { createReactiveDB } from 'svelte-idb/svelte';

export interface Todo {
	id?: number;
	text: string;
	done: boolean;
	createdAt: number;
}

export const db = createReactiveDB({
	name: 'my-app-db',
	version: 1,
	stores: {
		todos: {
			keyPath: 'id',
			autoIncrement: true // Auto-generates IDs for new records
		}
	}
});
```

### 2. Use Live Queries in your Components

Use the `.liveAll()`, `.liveGet()`, `.liveCount()`, or `.liveWhere()` methods. The `.current` property holds the reactive state and will automatically update whenever the underlying store changes.

```html
<!-- src/routes/+page.svelte -->
<script lang="ts">
	import { db } from '$lib/db';

	// 1. Create a live query
	// This automatically fetches data and reacts to any changes
	const todos = db.todos.liveAll();

	let text = $state('');

	async function addTodo() {
		// 2. Mutate the database
		// The `todos` query will automatically re-run and update the UI!
		await db.todos.add({ text, done: false, createdAt: Date.now() });
		text = '';
	}
</script>

<div>
	<input bind:value="{text}" placeholder="New todo..." />
	<button onclick="{addTodo}">Add</button>
</div>

<!-- 3. Consume the reactive state -->
{#if todos.loading}
<p>Loading...</p>
{:else if todos.error}
<p>Error: {todos.error.message}</p>
{:else}
<ul>
	{#each todos.current as todo (todo.id)}
	<li>{todo.text}</li>
	{/each}
</ul>
{/if}
```

---

## 📚 API Reference

For a complete interactive API reference, visit [idb.svelte-apps.me/docs](https://idb.svelte-apps.me/docs).

### `createDB(config)` and `createReactiveDB(config)`

`createDB` (from `svelte-idb`) is the core, framework-agnostic factory. `createReactiveDB` (from `svelte-idb/svelte`) wraps it and adds live queries. Both take the same `DatabaseConfig` and return an object where each store is available as a property.

**Configuration Options:**

- `name` (string): The database name. Must be unique per origin.
- `version` (number): The schema version. Increment this whenever you change the `stores` object.
- `stores` (object): Map of store names to their definitions (`keyPath`, `autoIncrement`, `indexes`, `hooks`).
- `ssr` (string | function): How to handle SSR. Defaults to `'noop'`. Can be `'throw'` or a custom handler function.
- `onUpgrade` (function): Custom migration callback for schema upgrades.
- `onBlocked` (function): Called when another tab blocks a version change.
- `debug` (boolean): Logs operations to the console. Defaults to `false`.
- `crossTab` (boolean): Broadcasts change notifications to other same-origin tabs. Defaults to `true` when `BroadcastChannel` exists.

**Database Methods (on both `createDB` and `createReactiveDB`):**

| Method                                          | Description                                                    | Return Type                 |
| :---------------------------------------------- | :------------------------------------------------------------- | :-------------------------- |
| **`getRawDB()`**                                | Access the underlying `IDBDatabase` promise.                   | `Promise<IDBDatabase>`      |
| **`close()`**                                   | Close the database connection and cross-tab channel.           | `Promise<void>`             |
| **`transaction(mode, storeNames, cb)`**         | Run an atomic multi-store transaction with automatic rollback. | `Promise<R>`                |
| **`export()`**                                  | Read every schema store into plain arrays of records.          | `Promise<ExportedDatabase>` |
| **`import(data, options?)`**                    | Import records per store. `merge` defaults to `true`.          | `Promise<void>`             |
| **`liveQuery(fn, storeNames)`** (reactive only) | Create a custom live query across multiple stores.             | `ILiveQuery<T>`             |

### Reactive Store Methods (`db.storeName.*`)

These methods return an `ILiveQuery` object containing reactive `$state` fields: `current`, `loading`, `error`, and `lastUpdatedAt` (milliseconds of the last successful query, `0` on SSR).

| Method                     | Description                                                         | Return Type                  |
| :------------------------- | :------------------------------------------------------------------ | :--------------------------- |
| **`liveAll()`**            | Reactively lists all records in the store.                          | `ILiveQuery<T[]>`            |
| **`liveGet(key)`**         | Reactively fetches a single record by its primary key.              | `ILiveQuery<T \| undefined>` |
| **`liveCount()`**          | Reactively tracks the total number of records.                      | `ILiveQuery<number>`         |
| **`liveWhere(indexName)`** | Chain index filters, then call `toArray()`, `first()`, or `count()` | `ILiveQueryBuilder<T>`       |

### Standard Store Methods (`db.storeName.*`)

All standard mutations automatically notify active LiveQueries to trigger Svelte updates. They return Promises. Store configs may also define synchronous `hooks` (`beforeAdd`, `afterAdd`, `beforePut`, `afterPut`, `beforeDelete`, `afterDelete`). A `beforeAdd` or `beforePut` hook that returns a value replaces the record that gets stored.

| Method                                      | Description                                            | Return Type               |
| :------------------------------------------ | :----------------------------------------------------- | :------------------------ |
| **`add(value)`**                            | Inserts a new record. Fails if the key already exists. | `Promise<IDBValidKey>`    |
| **`put(value)`**                            | Inserts or updates a record (upsert).                  | `Promise<IDBValidKey>`    |
| **`addMany(values)`**                       | Inserts multiple records in one atomic transaction.    | `Promise<IDBValidKey[]>`  |
| **`putMany(values)`**                       | Upserts multiple records in one atomic transaction.    | `Promise<IDBValidKey[]>`  |
| **`delete(key)`**                           | Removes a record by primary key.                       | `Promise<void>`           |
| **`deleteMany(keys)`**                      | Removes multiple records in one atomic transaction.    | `Promise<void>`           |
| **`clear()`**                               | Removes all records from the store.                    | `Promise<void>`           |
| **`get(key)`**                              | Fetches a single record (non-reactive).                | `Promise<T \| undefined>` |
| **`getAll()`**                              | Fetches all records (non-reactive).                    | `Promise<T[]>`            |
| **`getAllFromIndex(name, query?, count?)`** | Queries records via a secondary index.                 | `Promise<T[]>`            |
| **`where(indexName)`**                      | Starts a chainable index query builder.                | `IQueryBuilder<T>`        |

### Query Builder Methods (`db.storeName.where(indexName).*`)

Works on core stores and reactive stores. Every chain method returns a new builder.

| Method                                      | Description                                             |
| :------------------------------------------ | :------------------------------------------------------ |
| **`equals(value)`**                         | Matches records with an exact index value.              |
| **`between(a, b, lowerOpen?, upperOpen?)`** | Matches records within an index range by default.       |
| **`above(value)`**                          | Matches records strictly greater than the value.        |
| **`aboveOrEqual(value)`**                   | Matches records greater than or equal to the value.     |
| **`below(value)`**                          | Matches records strictly less than the value.           |
| **`belowOrEqual(value)`**                   | Matches records less than or equal to the value.        |
| **`anyOf(values)`**                         | Matches any of the given index values.                  |
| **`or(other)`**                             | Unions another builder on the same index.               |
| **`filter(predicate)`**                     | Keeps records the in-memory predicate accepts.          |
| **`distinct()`**                            | Drops records whose index key was already seen.         |
| **`orderBy(keyPath)`**                      | Sorts results by a record property in memory.           |
| **`reverse()`**                             | Reverses the final result order.                        |
| **`limit(n)`**                              | Limits records returned by `toArray()`.                 |
| **`offset(n)`**                             | Skips `n` matching records.                             |
| **`toArray()`**                             | Returns matching records in index order.                |
| **`first()`**                               | Returns the first matching record after `offset`.       |
| **`count()`**                               | Counts all matching records, ignoring `limit`/`offset`. |

---

## 🛠️ Advanced

### Secondary Indexes

You can define secondary indexes in your schema to enable querying by properties other than the primary key. Reactive indexed queries work through `liveWhere(index)` and return an `ILiveQuery` that updates when the store changes.

```typescript
const db = createReactiveDB({
	name: 'my-app-db',
	version: 1,
	stores: {
		users: {
			keyPath: 'id',
			indexes: {
				byEmail: { keyPath: 'email', unique: true },
				byAge: { keyPath: 'age' }
			}
		}
	}
});

// One-shot async reads
const adults = await db.users.getAllFromIndex('byAge', IDBKeyRange.lowerBound(18));
const adultsViaBuilder = await db.users.where('byAge').aboveOrEqual(18).toArray();

// Reactive indexed read
const liveAdults = db.users.liveWhere('byAge').aboveOrEqual(18).toArray();
```

### Transactions

`transaction()` opens one IndexedDB transaction across the named stores. If the callback throws or a request fails, all writes roll back.

```typescript
await db.transaction('readwrite', ['users', 'posts'], async (tx) => {
	const user = await tx.users.get(1);
	await tx.posts.add({ userId: 1, title: 'New Post' });
});
```

### Store Hooks

```typescript
const db = createDB({
	name: 'my-app-db',
	version: 1,
	stores: {
		users: {
			keyPath: 'id',
			autoIncrement: true,
			hooks: {
				beforeAdd(user) {
					return { ...user, createdAt: Date.now() };
				},
				afterAdd(key, user) {
					console.log('Inserted', key, user);
				}
			}
		}
	}
});
```

### Cross-Tab Sync

Cross-tab notifications are enabled by default when `BroadcastChannel` exists. Live queries in other tabs re-query IndexedDB when a store changes. Set `crossTab: false` to opt out.

```typescript
const db = createReactiveDB({
	name: 'my-app-db',
	version: 1,
	crossTab: false,
	stores: { todos: { keyPath: 'id', autoIncrement: true } }
});
```

### Export & Import

`export()` returns plain arrays keyed by store name. `import()` merges with existing rows by default, or clears each store first with `{ merge: false }`. Each store uses its own transaction, so import is not atomic across stores.

```typescript
const backup = await db.export();
await db.import(backup, { merge: false });
```

### SSR Safety

Because `svelte-idb` is designed for SvelteKit, rendering on the server (SSR) will safely "no-op" by default instead of crashing with `window is not defined`.

- `liveAll().current` will cleanly return an empty array `[]` on the server.
- `loading` will be `false` during SSR so skeleton loaders aren't triggered server-side.
- `lastUpdatedAt` is `0` on SSR, and `export()` returns `{}`.
- Once the component mounts in the browser, the real IndexedDB connection is established and data hydrates automatically.

---

## 🧪 Testing

The project uses Vitest Browser Mode with Playwright for real browser IndexedDB coverage, plus a Node suite for SSR behavior and a benchmark suite comparing svelte-idb, Dexie, and raw IndexedDB.

```bash
bun install
bunx playwright install chromium
bun run test:browser
bun run test:ssr
bun run bench
```

For continuous validation, the CI workflow runs:

- `bun run check`
- `bun run package`
- `bun run test:browser`
- `bun run test:ssr`

---

## ✅ Shipped

All of the core features below are shipped and tested:

- Reactive indexed queries via `liveWhere(index)` and `ILiveQuery.lastUpdatedAt`.
- Chainable `where()` queries with range operators, `limit()`, and `offset()`.
- Multi-store transactions with automatic rollback.
- Bulk operations (`addMany`, `putMany`, `deleteMany`) and synchronous store hooks.
- Cross-tab sync with `BroadcastChannel` (enabled by default where supported).
- `export()` and `import()` for plain-object backups, plus per-store atomic imports.
- SSR tests in Node and benchmarks against Dexie and raw IndexedDB.

Sync stays separate: optional `svelte-idb-sync` package, in planning, see docs/sync-plan.

## 📄 License

MIT © [Michael Obele](https://github.com/Michael-Obele)
