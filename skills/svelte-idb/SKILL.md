---
name: svelte-idb
description: Use svelte-idb for typed IndexedDB in Svelte 5 apps\: createReactiveDB/createDB schemas, liveAll/liveGet/liveCount/liveWhere live queries, chainable where() index queries with anyOf/or/filter/distinct/orderBy, multi-store transactions, bulk ops, sync or async hooks, entityClass revival, cross-tab sync, export/import, and SSR-safe defaults. Load when storing local-first data in the browser, replacing Dexie, or debugging IndexedDB reactivity.
---

# svelte-idb

Zero-dependency, SSR-safe, Svelte 5 runes-native IndexedDB wrapper. Peer: svelte ^5.0.0.

Machine-readable full API: https://idb.svelte-apps.me/llms.txt
Human docs: https://idb.svelte-apps.me/docs

## When to use

- Local-first or offline-capable Svelte/SvelteKit apps that store records in the browser.
- Replacing Dexie for local-only storage (no Dexie Cloud sync/auth exists here).
- Any task mentioning IndexedDB, live queries, or reactive local storage in Svelte.

## Imports

```ts
import { createDB } from 'svelte-idb'; // core, framework-agnostic
import { createReactiveDB } from 'svelte-idb/svelte'; // runes reactive layer
```

## Core patterns

Define the schema once in a shared module (`src/lib/db.ts`). Bump `version` on every schema change.

```ts
export const db = createReactiveDB({
	name: 'my-app',
	version: 1,
	stores: {
		todos: {
			keyPath: 'id',
			autoIncrement: true,
			indexes: { byDone: { keyPath: 'done' }, byCreatedAt: { keyPath: 'createdAt' } }
		}
	}
});
```

- Reads/writes: `add`, `put`, `get`, `getAll`, `delete`, `clear`, `count`; bulk `addMany`/`putMany`/`deleteMany` are single-transaction all-or-nothing.
- Indexed queries: `db.todos.where('byDone').equals(false).toArray()` plus `between/above/below/aboveOrEqual/belowOrEqual`, `anyOf([...])`, `or(otherBuilder)`, `filter(fn)`, `distinct()`, `orderBy(key)`, `reverse()`, `limit(n)`, `offset(n)`; terminals `toArray()`, `first()`, `count()`. Builders are immutable.
- Transactions: `db.transaction('readwrite', ['users', 'posts'], async (tx) => { ... })` or `db.transaction('readwrite', async (tx) => ...)` for all stores. Rolls back on throw. Keep awaits inside the callback IndexedDB-only.
- Live queries: `db.todos.liveAll()`, `liveGet(key)`, `liveCount()`, `liveWhere(index).equals(v).toArray()`. Read `.current`; check `.loading`/`.error`; call `.destroy()` on cleanup. Custom queries: `db.liveQuery(fn, ['storeA'])`.
- Hooks: per-store `hooks` or database `globalHooks` (per-store wins per hook name). `beforeAdd`/`beforePut` may return a replacement value and may be async.
- Entity mapping: `entityClass` in a store config revives reads via `Object.create(prototype)` (constructor never runs).
- Export/import: `db.export()` (one readonly snapshot transaction), `db.import(data, { merge })` (one atomic transaction).
- Cross-tab: on by default via BroadcastChannel; `crossTab: false` opts out (`DatabaseConfig.crossTab`).

## Pitfalls

- Saving Svelte reactive state directly throws `IDBDataCloneError`: store `$state.snapshot(value)` instead.
- Sequential `await`ed writes refresh live queries per write; use `addMany()` or fire writes unawaited in one turn for one batched refresh.
- `filter()`, `distinct()`, `orderBy()` run in memory over fetched matches; prefer index ranges for large sets.
- `count()` ignores `limit`/`offset`; `first()` ignores `limit`.
- Async after-hooks that await macrotasks (timers, network) inside a transaction may commit before a rollback can happen. Prefer sync after-hooks for rollback-critical logic.
- `live*` methods throw on transaction-scoped stores; use the database-level store for live queries.
- Reserved store names are rejected: `transaction`, `export`, `import`, `close`, `getRawDB`, `liveQuery`, `__proto__`, `constructor`, `prototype`.
- SSR: default `'noop'` returns safe defaults on the server; `'throw'` surfaces accidental server access; a function receives the operation name. A browser without IndexedDB throws `IDBError` instead of no-oping.

## Errors

`IDBError` base with `IDBNotFoundError` (`.storeName`), `IDBConstraintError` (`.key`), `IDBVersionError`, `IDBAbortError`, `IDBTimeoutError`, `IDBDataCloneError`. Catch by class, not message text.

## Verify (in the svelte-idb repo)

```bash
bun run check        # svelte-check (root library)
bun run test:browser # Vitest browser (Playwright Chromium) suite
bun run test:ssr     # Node-environment SSR tests
bun run package      # builds dist from src/lib
bun run --cwd apps/docs check && bun run --cwd apps/docs build  # docs site
```

On machines with inotify exhaustion, browser tests need `CHOKIDAR_USEPOLLING=true bun run test:browser`.
