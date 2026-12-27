/**
 * svelte-idb Documentation Data
 *
 * Central registry for all documentation pages.
 * Each page has a slug, title, description, and content sections.
 */

export interface CodeExample {
	title: string;
	language: string;
	code: string;
	description?: string;
}

export interface ApiItem {
	name: string;
	type: string;
	description: string;
	required?: boolean;
	default?: string;
}

export interface ContentSection {
	heading: string;
	text?: string;
	code?: CodeExample;
	apiTable?: ApiItem[];
	note?: string;
}

export interface DocPage {
	slug: string;
	title: string;
	description: string;
	category: string;
	order: number;
	sections: ContentSection[];
}

export interface DocCategory {
	name: string;
	order: number;
	pages: DocPage[];
}

// ─── Documentation Pages ──────────────────────────────────────

export const docs: DocPage[] = [
	// ═══════════════════════════════════════
	//  GETTING STARTED
	// ═══════════════════════════════════════
	{
		slug: 'installation',
		title: 'Installation',
		description:
			'Install svelte-idb, check the Svelte 5 requirement, and choose the core or reactive entry point.',
		category: 'Getting Started',
		order: 0,
		sections: [
			{
				heading: 'Install the package',
				text: 'Install svelte-idb using your preferred package manager.',
				code: {
					title: 'Terminal',
					language: 'bash',
					code: `# npm
npm install svelte-idb

# pnpm
pnpm add svelte-idb

# bun
bun add svelte-idb`
				}
			},
			{
				heading: 'Requirements',
				text: 'svelte-idb requires Svelte 5 (runes mode) and works with SvelteKit out of the box. Svelte is the only peer dependency.',
				apiTable: [
					{
						name: 'Svelte',
						type: '^5.0.0',
						description: 'Svelte 5 with runes support',
						required: true
					},
					{
						name: 'SvelteKit',
						type: 'Any',
						description: 'Optional. SSR safety is built-in',
						required: false
					},
					{
						name: 'TypeScript',
						type: 'Recommended',
						description: 'Full type inference for schemas',
						required: false
					}
				]
			},
			{
				heading: 'Two entry points',
				text: 'The library provides two import paths for different use cases.',
				code: {
					title: 'imports.ts',
					language: 'typescript',
					code: `// Core: framework-agnostic, no Svelte dependency
import { createDB } from 'svelte-idb';

// Reactive: Svelte 5 runes integration
import { createReactiveDB } from 'svelte-idb/svelte';`
				},
				note: 'Use the reactive entry point for Svelte projects. The core entry point is useful for shared logic or non-Svelte contexts.'
			}
		]
	},
	{
		slug: 'quick-start',
		title: 'Quick Start',
		description: 'Create your first reactive IndexedDB database in under a minute.',
		category: 'Getting Started',
		order: 1,
		sections: [
			{
				heading: 'Define your database',
				text: 'Use createReactiveDB() to define your database schema and get back a fully typed, reactive database instance.',
				code: {
					title: '+page.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  import { createReactiveDB } from 'svelte-idb/svelte';

  const db = createReactiveDB({
    name: 'my-app',
    version: 1,
    stores: {
      todos: { keyPath: 'id', autoIncrement: true }
    }
  });
</script>`
				}
			},
			{
				heading: 'Create a live query',
				text: 'Live queries automatically update when data changes. You do not need to refresh them by hand.',
				code: {
					title: '+page.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  // ... db definition above

  interface Todo {
    id?: number;
    text: string;
    done: boolean;
  }

  const todos = db.todos.liveAll();

  async function addTodo(text: string) {
    await db.todos.add({ text, done: false });
    // todos.current updates automatically!
  }
</script>

<ul>
  {#each todos.current as todo (todo.id)}
    <li>{todo.text}</li>
  {/each}
</ul>`
				}
			},
			{
				heading: 'Full example',
				text: 'Here is a complete working example of a todo app with add, toggle, and delete functionality.',
				code: {
					title: 'todo-app.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  import { createReactiveDB } from 'svelte-idb/svelte';

  interface Todo {
    id?: number;
    text: string;
    done: boolean;
  }

  const db = createReactiveDB({
    name: 'todo-app',
    version: 1,
    stores: {
      todos: { keyPath: 'id', autoIncrement: true }
    }
  });

  const todos = db.todos.liveAll();
  const count = db.todos.liveCount();
  let newText = $state('');

  async function addTodo() {
    if (!newText.trim()) return;
    await db.todos.add({ text: newText, done: false });
    newText = '';
  }

  async function toggleTodo(todo: Todo) {
    await db.todos.put({ ...todo, done: !todo.done });
  }

  async function deleteTodo(id: number) {
    await db.todos.delete(id);
  }
</script>

<form onsubmit={(e) => { e.preventDefault(); addTodo(); }}>
  <input bind:value={newText} placeholder="What needs to be done?" />
  <button type="submit">Add ({count.current} total)</button>
</form>

<ul>
  {#each todos.current as todo (todo.id)}
    <li>
      <input type="checkbox"
        checked={todo.done}
        onchange={() => toggleTodo(todo)} />
      <span class:done={todo.done}>{todo.text}</span>
      <button onclick={() => deleteTodo(todo.id!)}>×</button>
    </li>
  {/each}
</ul>`
				}
			}
		]
	},

	// ═══════════════════════════════════════
	//  CORE API
	// ═══════════════════════════════════════
	{
		slug: 'create-db',
		title: 'createDB()',
		description:
			'The core factory function that opens an IndexedDB connection and creates typed Store instances.',
		category: 'Core API',
		order: 10,
		sections: [
			{
				heading: 'Usage',
				text: 'createDB() is the framework-agnostic entry point. It takes a DatabaseConfig object and returns a Database instance with typed store accessors.',
				code: {
					title: 'database.ts',
					language: 'typescript',
					code: `import { createDB } from 'svelte-idb';

const db = createDB({
  name: 'my-app',
  version: 1,
  stores: {
    users: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: {
        byEmail: { keyPath: 'email', unique: true }
      }
    },
    posts: {
      keyPath: 'slug',
      autoIncrement: false
    }
  }
});

// Typed store access
await db.users.add({ name: 'Alice', email: 'alice@example.com' });
const user = await db.users.get(1);
const allPosts = await db.posts.getAll();`
				}
			},
			{
				heading: 'DatabaseConfig',
				text: 'The configuration object passed to createDB() and createReactiveDB().',
				apiTable: [
					{
						name: 'name',
						type: 'string',
						description: 'Name of the IndexedDB database',
						required: true
					},
					{
						name: 'version',
						type: 'number',
						description: 'Schema version. Increment when changing stores or indexes',
						required: true
					},
					{
						name: 'stores',
						type: 'DBSchema',
						description: 'Object mapping store names to their configuration',
						required: true
					},
					{
						name: 'ssr',
						type: 'SSRStrategy',
						description: 'How to handle server-side calls',
						required: false,
						default: "'noop'"
					},
					{
						name: 'onUpgrade',
						type: 'function',
						description: 'Custom migration callback for onupgradeneeded',
						required: false
					},
					{
						name: 'onBlocked',
						type: 'function',
						description: 'Called when another tab blocks version change',
						required: false
					},
					{
						name: 'debug',
						type: 'boolean',
						description: 'Enable console logging for all operations',
						required: false,
						default: 'false'
					},
					{
						name: 'globalHooks',
						type: 'StoreHooks<Record<string, unknown>>',
						description:
							'Hooks applied to every store. A per-store hook of the same name replaces the global one',
						required: false
					},
					{
						name: 'crossTab',
						type: 'boolean',
						description: 'Broadcast change notifications to other same-origin tabs',
						required: false,
						default: 'true when BroadcastChannel exists'
					}
				]
			},
			{
				heading: 'StoreConfig',
				text: 'Configuration for each object store.',
				apiTable: [
					{
						name: 'keyPath',
						type: 'string',
						description: 'The property used as the primary key',
						required: true
					},
					{
						name: 'autoIncrement',
						type: 'boolean',
						description: 'Auto-generate keys when not provided',
						required: false,
						default: 'false'
					},
					{
						name: 'indexes',
						type: 'Record<string, IndexConfig>',
						description: 'Secondary indexes for querying',
						required: false
					},
					{
						name: 'hooks',
						type: 'StoreHooks<Record<string, unknown>>',
						description:
							'Before and after hooks for store mutations. Sync or async; see Store hooks',
						required: false
					},
					{
						name: 'entityClass',
						type: 'abstract new (...args: any[]) => object',
						description:
							'Class whose prototype reads are revived into. Instances are created without calling the constructor',
						required: false
					}
				]
			},
			{
				heading: 'IndexConfig',
				text: 'Configuration for secondary indexes on a store.',
				apiTable: [
					{
						name: 'keyPath',
						type: 'string | string[]',
						description: 'The property (or properties) to index',
						required: true
					},
					{
						name: 'unique',
						type: 'boolean',
						description: 'Whether indexed values must be unique',
						required: false,
						default: 'false'
					},
					{
						name: 'multiEntry',
						type: 'boolean',
						description: 'If keyPath is an array value, index each element',
						required: false,
						default: 'false'
					}
				]
			},
			{
				heading: 'Database methods',
				text: 'The returned Database object provides these utility methods in addition to the typed store accessors.',
				apiTable: [
					{
						name: 'getRawDB()',
						type: 'Promise<IDBDatabase>',
						description: 'Get the underlying native IDBDatabase instance'
					},
					{ name: 'close()', type: 'Promise<void>', description: 'Close the database connection' },
					{
						name: 'transaction(mode, storeNames, callback)',
						type: 'Promise<R>',
						description: 'Run an atomic multi-store transaction with rollback on error'
					},
					{
						name: 'export()',
						type: 'Promise<ExportedDatabase>',
						description: 'Read every schema store into a plain object of arrays'
					},
					{
						name: 'import(data, options?)',
						type: 'Promise<void>',
						description:
							'Import all payload stores in one atomic transaction, merging or replacing existing rows'
					}
				]
			},
			{
				heading: 'Raw handle and closing',
				text: 'getRawDB() exposes the native IDBDatabase for escape hatches like storage estimates. close() shuts the connection and stops cross-tab messages. On the server, getRawDB() rejects instead of hanging.',
				code: {
					title: 'raw-db.ts',
					language: 'typescript',
					code: `const raw = await db.getRawDB();
const estimate = await raw.storage?.estimate();

await db.close();`
				}
			}
		]
	},
	{
		slug: 'store-operations',
		title: 'Store Operations',
		description:
			'add(), put(), get(), delete(), deleteMany(), bulk writes, and mutation hooks available on every store.',
		category: 'Core API',
		order: 11,
		sections: [
			{
				heading: 'Overview',
				text: 'Every store in a svelte-idb database implements the IStore<T> interface, providing a complete set of CRUD and bulk operations. All operations return Promises and are fully type-safe.'
			},
			{
				heading: 'Caveat: Saving Reactive State',
				text: 'IndexedDB relies on the structured clone algorithm. Svelte 5 reactive proxies cannot be cloned directly and will throw an IDBDataCloneError. Always snapshot your reactive state before saving it to the database.',
				code: {
					title: 'snapshot.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  // If 'user' is a reactive $state object:
  const plainUser = $state.snapshot(user);
  await db.users.put(plainUser);
</script>`
				}
			},
			{
				heading: 'add(value)',
				text: 'Insert a new record. Throws IDBConstraintError if the key already exists.',
				code: {
					title: 'add.ts',
					language: 'typescript',
					code: `// With autoIncrement: true, id is generated
const key = await db.users.add({ name: 'Alice' });
console.log(key); // 1

// With autoIncrement: false, key must be in value
await db.posts.add({ slug: 'hello-world', title: 'Hello' });`
				}
			},
			{
				heading: 'put(value)',
				text: 'Insert or update a record. If a record with the same key exists, it is replaced.',
				code: {
					title: 'put.ts',
					language: 'typescript',
					code: `// Update an existing record
await db.users.put({ id: 1, name: 'Alice Updated' });

// Or insert a new one
await db.users.put({ name: 'Bob' }); // auto-generates id`
				}
			},
			{
				heading: 'addMany(values)',
				text: 'Insert multiple records in one readwrite transaction. If any record fails, the whole batch rolls back. On success it returns the generated keys in input order, and sends one batch notification.',
				code: {
					title: 'add-many.ts',
					language: 'typescript',
					code: `const keys = await db.users.addMany([
  { name: 'Alice' },
  { name: 'Bob' }
]);
console.log(keys); // [1, 2]`
				}
			},
			{
				heading: 'putMany(values)',
				text: 'Insert or replace multiple records in one readwrite transaction. Like addMany(), it is all-or-nothing and returns the keys in input order.',
				code: {
					title: 'put-many.ts',
					language: 'typescript',
					code: `const keys = await db.users.putMany([
  { id: 1, name: 'Alice Updated' },
  { id: 2, name: 'Bob Updated' }
]);`
				}
			},
			{
				heading: 'get(key)',
				text: 'Retrieve a single record by its primary key. Returns undefined if not found.',
				code: {
					title: 'get.ts',
					language: 'typescript',
					code: `const user = await db.users.get(1);
if (user) {
  console.log(user.name); // "Alice"
}`
				}
			},
			{
				heading: 'getAll()',
				text: 'Retrieve all records from the store.',
				code: {
					title: 'getAll.ts',
					language: 'typescript',
					code: `const users = await db.users.getAll();
console.log(users.length); // number of records`
				}
			},
			{
				heading: 'getAllFromIndex(indexName, query?, count?)',
				text: 'Query records using a secondary index.',
				code: {
					title: 'getAllFromIndex.ts',
					language: 'typescript',
					code: `// Get user by email index
const results = await db.users.getAllFromIndex(
  'byEmail',
  'alice@example.com'
);

// Get users with IDBKeyRange
const range = IDBKeyRange.bound('a', 'b');
const filtered = await db.users.getAllFromIndex('byEmail', range);`
				}
			},
			{
				heading: 'delete(key)',
				text: 'Remove a single record by its primary key.',
				code: {
					title: 'delete.ts',
					language: 'typescript',
					code: `await db.users.delete(1);`
				}
			},
			{
				heading: 'deleteMany(keys)',
				text: 'Remove multiple records in one readwrite transaction. A failed request rolls back the whole batch, and one batch notification fires after commit.',
				code: {
					title: 'delete-many.ts',
					language: 'typescript',
					code: `await db.users.deleteMany([1, 2, 3]);`
				}
			},
			{
				heading: 'clear()',
				text: 'Remove all records from the store.',
				code: {
					title: 'clear.ts',
					language: 'typescript',
					code: `await db.users.clear();`
				}
			},
			{
				heading: 'count()',
				text: 'Get the number of records in the store.',
				code: {
					title: 'count.ts',
					language: 'typescript',
					code: `const total = await db.users.count();
console.log(\`\${total} users in database\`);`
				}
			},
			{
				heading: 'Store hooks',
				text: 'Add a hooks object to a store config, or one globalHooks object on the database config that applies to every store. A per-store hook replaces the global hook of the same name. Hooks may be async: a beforeAdd or beforePut hook that returns a value replaces the record that gets stored, and returning nothing keeps the input. A throwing before hook prevents the write. Inside a transaction, keep hook awaits on IndexedDB work only, because a non-IndexedDB await lets the transaction auto-commit early.',
				code: {
					title: 'hooks.ts',
					language: 'typescript',
					code: `const db = createDB({
  name: 'my-app',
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
        },
        beforeDelete(key) {
          console.log('Deleting', key);
        }
      }
    }
  }
});`
				},
				apiTable: [
					{
						name: 'beforeAdd(value)',
						type: '(value: T) => T | void',
						description: 'Runs before add and addMany. Return a value to replace the record'
					},
					{
						name: 'afterAdd(key, value)',
						type: '(key: IDBValidKey, value: T) => void',
						description: 'Runs after an add succeeds'
					},
					{
						name: 'beforePut(value)',
						type: '(value: T) => T | void',
						description: 'Runs before put and putMany. Return a value to replace the record'
					},
					{
						name: 'afterPut(key, value)',
						type: '(key: IDBValidKey, value: T) => void',
						description: 'Runs after a put succeeds'
					},
					{
						name: 'beforeDelete(key)',
						type: '(key: IDBValidKey) => void',
						description: 'Runs before delete and deleteMany'
					},
					{
						name: 'afterDelete(key)',
						type: '(key: IDBValidKey) => void',
						description: 'Runs after a delete succeeds'
					}
				],
				note: 'In bulk calls and inside transaction(), after hooks are deferred until the transaction commits, so a rollback never reports success and an aborted batch drops its deferred hooks. For a single unbound write, a throwing after hook aborts that write.'
			},
			{
				heading: 'Async and global hooks',
				text: 'Hooks may return promises. globalHooks on the database config apply to every store; a per-store hook with the same name replaces the global one for that store. Awaited before hooks run before the write is queued. Inside a transaction, keep hook awaits on IndexedDB work only.',
				code: {
					title: 'global-hooks.ts',
					language: 'typescript',
					code: `const db = createDB({
  name: 'my-app',
  version: 1,
  globalHooks: {
    async beforeAdd(record) {
      return { ...record, updatedAt: Date.now() };
    }
  },
  stores: {
    users: {
      keyPath: 'id',
      autoIncrement: true,
      hooks: {
        // Replaces the global beforeAdd for this store only
        async beforeAdd(user) {
          const email = await normalizeEmail(user.email);
          return { ...user, email };
        }
      }
    }
  }
});`
				}
			},
			{
				heading: 'API Reference',
				apiTable: [
					{
						name: 'add(value)',
						type: 'Promise<IDBValidKey>',
						description: 'Insert a new record, returns the generated key'
					},
					{
						name: 'put(value)',
						type: 'Promise<IDBValidKey>',
						description: 'Insert or replace a record'
					},
					{
						name: 'addMany(values)',
						type: 'Promise<IDBValidKey[]>',
						description:
							'Insert multiple records in one atomic transaction, returns keys in input order'
					},
					{
						name: 'putMany(values)',
						type: 'Promise<IDBValidKey[]>',
						description:
							'Upsert multiple records in one atomic transaction, returns keys in input order'
					},
					{
						name: 'get(key)',
						type: 'Promise<T | undefined>',
						description: 'Retrieve a record by primary key'
					},
					{ name: 'getAll()', type: 'Promise<T[]>', description: 'Retrieve all records' },
					{
						name: 'getAllFromIndex()',
						type: 'Promise<T[]>',
						description: 'Query records via a secondary index'
					},
					{
						name: 'where(indexName)',
						type: 'IQueryBuilder<T>',
						description: 'Create a chainable index query builder'
					},
					{ name: 'delete(key)', type: 'Promise<void>', description: 'Remove a record by key' },
					{
						name: 'deleteMany(keys)',
						type: 'Promise<void>',
						description: 'Remove multiple records in one atomic transaction'
					},
					{ name: 'clear()', type: 'Promise<void>', description: 'Remove all records' },
					{ name: 'count()', type: 'Promise<number>', description: 'Count total records' }
				]
			}
		]
	},
	{
		slug: 'query-builder',
		title: 'Query Builder',
		description:
			'Fluent index filtering with equals, ranges, anyOf, or, filter, distinct, orderBy, limit, and offset.',
		category: 'Core API',
		order: 12,
		sections: [
			{
				heading: 'Overview',
				text: 'The query builder is returned by where(indexName) on any store. It lets you chain index filters before executing a query with toArray(), first(), or count(). Use it for reusable lookups and range queries when getAllFromIndex() is too rigid.'
			},
			{
				heading: 'Usage',
				code: {
					title: 'query-builder.ts',
					language: 'typescript',
					code: `const adults = await db.users.where('byAge').aboveOrEqual(18).toArray();

const firstAdult = await db.users.where('byAge').aboveOrEqual(18).first();

const totalAdults = await db.users.where('byAge').between(18, 64).count();

// Skip the first 10 matches and take the next 5
const page = await db.users
  .where('byAge')
  .aboveOrEqual(18)
  .offset(10)
  .limit(5)
  .toArray();

// Compound pipeline: union, in-memory filter, dedupe, sort, then page
const results = await db.users
  .where('byAge')
  .aboveOrEqual(18)
  .or(db.users.where('byAge').equals(17))
  .filter((u) => u.active)
  .distinct()
  .orderBy('name')
  .offset(10)
  .limit(5)
  .toArray();`
				}
			},
			{
				heading: 'QueryBuilder API',
				apiTable: [
					{
						name: 'equals(value)',
						type: 'IQueryBuilder<T>',
						description: 'Match a single index value'
					},
					{
						name: 'between(lower, upper, lowerOpen?, upperOpen?)',
						type: 'IQueryBuilder<T>',
						description: 'Match values within an index range'
					},
					{
						name: 'above(value)',
						type: 'IQueryBuilder<T>',
						description: 'Match values greater than the given value'
					},
					{
						name: 'aboveOrEqual(value)',
						type: 'IQueryBuilder<T>',
						description: 'Match values greater than or equal to the given value'
					},
					{
						name: 'below(value)',
						type: 'IQueryBuilder<T>',
						description: 'Match values less than the given value'
					},
					{
						name: 'belowOrEqual(value)',
						type: 'IQueryBuilder<T>',
						description: 'Match values less than or equal to the given value'
					},
					{
						name: 'anyOf(values)',
						type: 'IQueryBuilder<T>',
						description: 'Match any of the given index values. Replaces the main range'
					},
					{
						name: 'or(otherBuilder)',
						type: 'IQueryBuilder<T>',
						description: 'Union this range with another builder on the same store and index'
					},
					{
						name: 'filter(predicate)',
						type: 'IQueryBuilder<T>',
						description: 'Keep records where the synchronous predicate returns true. Runs in memory'
					},
					{
						name: 'distinct()',
						type: 'IQueryBuilder<T>',
						description: 'Drop records whose index key was already seen. First match wins'
					},
					{
						name: 'orderBy(keyPath)',
						type: 'IQueryBuilder<T>',
						description: 'Sort results by a record property in memory, after filtering'
					},
					{
						name: 'reverse()',
						type: 'IQueryBuilder<T>',
						description: 'Reverse the final result order'
					},
					{
						name: 'limit(n)',
						type: 'IQueryBuilder<T>',
						description:
							'Limit the number of records returned by toArray(). Throws RangeError if n is not a non-negative integer'
					},
					{
						name: 'offset(n)',
						type: 'IQueryBuilder<T>',
						description:
							'Skip n matching records before returning results. Throws RangeError if n is not a non-negative integer'
					},
					{
						name: 'toArray()',
						type: 'Promise<T[]>',
						description: 'Resolve matching records in index order, honoring limit and offset'
					},
					{
						name: 'first()',
						type: 'Promise<T | undefined>',
						description: 'Resolve the first matching record after offset, ignoring limit'
					},
					{
						name: 'count()',
						type: 'Promise<number>',
						description: 'Count all matching records. Ignores limit and offset'
					}
				]
			},
			{
				heading: 'Set operations and ordering',
				text: 'anyOf() matches several exact index values at once and replaces the main range. reverse() flips the final order. Both compose with filter(), distinct(), orderBy(), limit(), and offset() in one chain.',
				code: {
					title: 'set-ops.ts',
					language: 'typescript',
					code: `// Any of several exact values
const some = await db.users.where('byEmail').anyOf(['a@x.dev', 'b@x.dev']).toArray();

// Newest first: reverse the index order
const newest = await db.todos.where('byCreatedAt').above(0).reverse().limit(10).toArray();`
				}
			},
			{
				heading: 'Notes',
				text: 'QueryBuilder works on both core stores and reactive stores, since createReactiveDB() forwards the same query API through ReactiveStore. Every chain method returns a new builder and leaves the original untouched.',
				note: 'Use getAllFromIndex() when you only need a single one-shot index lookup. Use where() when you need reusable filters, range operators, limit, or offset. filter(), distinct(), and orderBy() run in memory over the fetched matches, so index ranges stay the fast path. For reactive indexed reads, use liveWhere() instead.'
			}
		]
	},
	{
		slug: 'transactions',
		title: 'Transactions',
		description: 'Atomic multi-store writes with automatic rollback on error.',
		category: 'Core API',
		order: 13,
		sections: [
			{
				heading: 'Usage',
				text: 'db.transaction() opens one IndexedDB transaction across the store names you list, or across every store in your schema when you pass only a callback: db.transaction(mode, callback). The callback receives tx-scoped stores keyed by name, and the promise resolves with the callback result after the transaction commits.',
				code: {
					title: 'transactions.ts',
					language: 'typescript',
					code: `await db.transaction('readwrite', ['users', 'posts'], async (tx) => {
  const user = await tx.users.get(1);
  await tx.posts.add({ userId: 1, title: 'New Post' });

// Every store in the schema, no list needed
await db.transaction('readwrite', async (tx) => {
  await tx.posts.add({ userId: 1, title: 'New Post' });
});`
				}
			},
			{
				heading: 'Rollback semantics',
				text: 'If the callback throws or rejects, or any queued request fails, the transaction aborts and every write in it is rolled back. The promise rejects with a wrapped IDB error. Passing a store name that is not in your schema throws IDBNotFoundError. On commit, after hooks run and one batch notification fires per touched store.',
				note: 'A key returned by tx.users.add() resolves on request success, before the outer transaction commits. Use the transaction() promise to know whether the whole batch committed.'
			},
			{
				heading: 'Transaction-scoped stores',
				text: 'Stores passed to the callback implement IStore<T>, including where(), addMany(), putMany(), and deleteMany(). Their reads and writes share the outer transaction, so await each operation inside the callback to keep the transaction active.',
				code: {
					title: 'tx-stores.ts',
					language: 'typescript',
					code: `const total = await db.transaction('readwrite', ['users', 'logs'], async (tx) => {
  const ids = await tx.users.addMany([{ name: 'Alice' }, { name: 'Bob' }]);
  const admins = await tx.users.where('byRole').equals('admin').toArray();
  await tx.logs.add({ action: 'seed', count: admins.length });
  return ids.length;
});`
				}
			},
			{
				heading: 'createReactiveDB() variant',
				text: 'createReactiveDB().transaction() has the same signature, but the tx stores are ReactiveStore instances. Their live* methods throw inside a transaction because the tx dies on commit; use the database-level store for live queries. Commit-time notifications refresh active live queries, and a rolled-back transaction sends no notifications.',
				apiTable: [
					{
						name: 'transaction(mode, storeNames, callback)',
						type: 'Promise<R>',
						description:
							'mode is an IDBTransactionMode; storeNames is one name, an array of names, or omitted (second argument is the callback) to cover every store'
					},
					{
						name: 'callback(tx)',
						type: '(tx) => R | Promise<R>',
						description: 'Receives IStore instances (or ReactiveStore instances on a reactive DB)'
					}
				]
			},
			{
				heading: 'SSR behavior',
				text: 'On the server, transaction() calls the configured ssr handler and runs the callback with noop stores, then resolves with its return value. With ssr: "throw", it returns a rejected promise before calling the callback. Unknown store names still throw IDBNotFoundError.'
			}
		]
	},

	// ═══════════════════════════════════════
	//  REACTIVE LAYER
	// ═══════════════════════════════════════
	{
		slug: 'create-reactive-db',
		title: 'createReactiveDB()',
		description: 'The Svelte 5 reactive wrapper that adds live queries to every store.',
		category: 'Reactive Layer',
		order: 2,
		sections: [
			{
				heading: 'Overview',
				text: 'createReactiveDB() wraps createDB() and returns a ReactiveDatabase where every store is a ReactiveStore with liveAll(), liveGet(), liveCount(), and liveWhere() methods. These live queries use Svelte 5 $state runes under the hood, so your UI updates automatically when data changes.'
			},
			{
				heading: 'Usage',
				code: {
					title: '+page.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  import { createReactiveDB } from 'svelte-idb/svelte';

  const db = createReactiveDB({
    name: 'my-app',
    version: 1,
    stores: {
      notes: { keyPath: 'id', autoIncrement: true },
      tags: { keyPath: 'name' }
    }
  });

  // Every store gets reactive methods
  const allNotes = db.notes.liveAll();
  const noteCount = db.notes.liveCount();
  const singleNote = db.notes.liveGet(1);
</script>

<p>Total: {noteCount.current}</p>

{#each allNotes.current as note (note.id)}
  <div>{note.title}</div>
{/each}`
				}
			},
			{
				heading: 'ReactiveDatabase type',
				text: 'The returned type extends the base Database with reactive stores and a liveQuery() method.',
				apiTable: [
					{
						name: '[storeName]',
						type: 'ReactiveStore<T>',
						description: 'Each store from your schema becomes a ReactiveStore'
					},
					{
						name: 'getRawDB()',
						type: 'Promise<IDBDatabase>',
						description: 'Access the underlying IndexedDB instance'
					},
					{ name: 'close()', type: 'Promise<void>', description: 'Close the database connection' },
					{
						name: 'liveQuery(fn, stores)',
						type: 'ILiveQuery<T>',
						description: 'Create a custom live query across multiple stores'
					},
					{
						name: 'transaction(mode, storeNames, callback)',
						type: 'Promise<R>',
						description: 'Run a multi-store transaction with ReactiveStore instances'
					},
					{
						name: 'export()',
						type: 'Promise<ExportedDatabase>',
						description: 'Read every schema store into a plain object of arrays'
					},
					{
						name: 'import(data, options?)',
						type: 'Promise<void>',
						description: 'Import records per store'
					}
				]
			},
			{
				heading: 'Custom live queries',
				text: 'Use liveQuery() for complex queries that span multiple stores or need custom logic.',
				code: {
					title: 'custom-query.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  const db = createReactiveDB({
    name: 'blog',
    version: 1,
    stores: {
      posts: { keyPath: 'id', autoIncrement: true },
      comments: { keyPath: 'id', autoIncrement: true }
    }
  });

  // Custom query that reacts to changes in both stores
  const stats = db.liveQuery(
    async () => {
      const posts = await db.posts.getAll();
      const comments = await db.comments.getAll();
      return {
        postCount: posts.length,
        commentCount: comments.length
      };
    },
    ['posts', 'comments']
  );
</script>

<p>{stats.current.postCount} posts, {stats.current.commentCount} comments</p>`
				}
			}
		]
	},
	{
		slug: 'live-query',
		title: 'Live Queries — liveAll() / liveGet() / liveCount()',
		description:
			'liveAll(), liveGet(), and liveCount() keep query results in sync with $state automatically.',
		category: 'Reactive Layer',
		order: 3,
		sections: [
			{
				heading: 'How it works',
				text: 'LiveQuery<T> is a class that wraps an async query function and automatically re-executes it whenever the underlying store data changes. It uses Svelte 5 $state runes internally, so any component reading .current will re-render when the data updates. The ChangeNotifier system uses microtask batching, so mutations started synchronously in the same turn coalesce into a single re-query.'
			},
			{
				heading: 'Properties',
				apiTable: [
					{
						name: 'current',
						type: 'T',
						description: 'The current query result (reactive via $state)'
					},
					{ name: 'loading', type: 'boolean', description: 'True while the query is executing' },
					{
						name: 'error',
						type: 'Error | null',
						description: 'The last error, or null if successful'
					},
					{
						name: 'lastUpdatedAt',
						type: 'number',
						description:
							'Timestamp in ms of the last successful query. 0 before the first success and on SSR'
					}
				],
				note: 'lastUpdatedAt uses Date.now(), so two successes within the same millisecond share a timestamp.'
			},
			{
				heading: 'Methods',
				apiTable: [
					{
						name: 'refresh()',
						type: 'Promise<void>',
						description: 'Manually re-execute the query'
					},
					{
						name: 'destroy()',
						type: 'void',
						description: 'Unsubscribe from change notifications and stop updating'
					}
				]
			},
			{
				heading: 'Loading and error states',
				code: {
					title: 'states.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  const items = db.items.liveAll();
</script>

{#if items.loading}
  <p>Loading...</p>
{:else if items.error}
  <p>Error: {items.error.message}</p>
{:else if items.current.length === 0}
  <p>No items yet.</p>
{:else}
  {#each items.current as item (item.id)}
    <div>{item.name}</div>
  {/each}
{/if}`
				}
			},
			{
				heading: 'Reactive store methods',
				text: 'ReactiveStore provides convenience methods that return LiveQuery instances, including liveWhere() for indexed reads.',
				apiTable: [
					{
						name: 'liveAll()',
						type: 'ILiveQuery<T[]>',
						description: 'Live query for all records. Updates on any mutation'
					},
					{
						name: 'liveGet(key)',
						type: 'ILiveQuery<T | undefined>',
						description: 'Live query for a single record by key'
					},
					{
						name: 'liveCount()',
						type: 'ILiveQuery<number>',
						description: 'Live count of records in the store'
					},
					{
						name: 'liveWhere(indexName)',
						type: 'ILiveQueryBuilder<T>',
						description:
							'Chain index filters, then call toArray(), first(), or count() for live results'
					}
				]
			}
		]
	},
	{
		slug: 'reactive-queries',
		title: 'liveWhere() — Reactive Indexed Queries',
		description: 'Filter indexes reactively with liveWhere() and read lastUpdatedAt timestamps.',
		category: 'Reactive Layer',
		order: 4,
		sections: [
			{
				heading: 'liveWhere(indexName)',
				text: 'liveWhere() returns an immutable ILiveQueryBuilder<T> that mirrors the core query builder, including anyOf(), or(), filter(), distinct(), orderBy(), and reverse(). Chain index and pipeline operators, then call toArray(), first(), or count() to get an ILiveQuery that re-runs when the store changes.',
				code: {
					title: 'live-where.svelte',
					language: 'svelte',
					code: `<script lang="ts">
  const openTodos = db.todos.liveWhere('byDone').equals(false).toArray();
  const recentOpen = db.todos
    .liveWhere('byDone')
    .equals(false)
    .offset(5)
    .limit(10)
    .toArray();
  const firstDone = db.todos.liveWhere('byDone').equals(true).first();
  const doneCount = db.todos.liveWhere('byDone').equals(true).count();
  const flagged = db.todos.liveWhere('byDone').anyOf([true, false]).filter((t) => t.text.includes('!')).toArray();
</script>

<p>{doneCount.current} done, updated at {new Date(doneCount.lastUpdatedAt).toLocaleTimeString()}</p>

{#each openTodos.current as todo (todo.id)}
  <p>{todo.text}</p>
{/each}`
				}
			},
			{
				heading: 'Builder API',
				apiTable: [
					{
						name: 'equals(value)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match a single index value'
					},
					{
						name: 'between(lower, upper, lowerOpen?, upperOpen?)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match values within an index range'
					},
					{
						name: 'above(value)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match values greater than the given value'
					},
					{
						name: 'aboveOrEqual(value)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match values greater than or equal to the given value'
					},
					{
						name: 'below(value)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match values less than the given value'
					},
					{
						name: 'belowOrEqual(value)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match values less than or equal to the given value'
					},
					{
						name: 'anyOf(values)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Match any of the given index values. Replaces the main range'
					},
					{
						name: 'or(otherBuilder)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Union this range with another live builder on the same store and index'
					},
					{
						name: 'filter(predicate)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Keep records where the synchronous predicate returns true. Runs in memory'
					},
					{
						name: 'distinct()',
						type: 'ILiveQueryBuilder<T>',
						description: 'Drop records whose index key was already seen. First match wins'
					},
					{
						name: 'orderBy(keyPath)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Sort results by a record property in memory, after filtering'
					},
					{
						name: 'reverse()',
						type: 'ILiveQueryBuilder<T>',
						description: 'Reverse the final result order'
					},
					{
						name: 'limit(n)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Limit records returned by toArray(). Throws RangeError for invalid values'
					},
					{
						name: 'offset(n)',
						type: 'ILiveQueryBuilder<T>',
						description: 'Skip n matching records. Throws RangeError for invalid values'
					},
					{
						name: 'toArray()',
						type: 'ILiveQuery<T[]>',
						description: 'Live array of matching records, initial value []'
					},
					{
						name: 'first()',
						type: 'ILiveQuery<T | undefined>',
						description: 'Live first matching record after offset, initial value undefined'
					},
					{
						name: 'count()',
						type: 'ILiveQuery<number>',
						description: 'Live count of all matching records, initial value 0'
					}
				],
				note: 'count() ignores limit and offset, and first() ignores limit, matching the core query builder. filter(), distinct(), and orderBy() run in memory over the fetched matches on every re-query.'
			},
			{
				heading: 'lastUpdatedAt',
				text: 'Every ILiveQuery exposes lastUpdatedAt, a timestamp in milliseconds set to Date.now() on each successful query. It starts at 0 before the first success and stays 0 on SSR. Errors and destroy() do not update it. Call destroy() when you no longer need a live query to unsubscribe from change notifications.'
			}
		]
	},

	// ═══════════════════════════════════════
	//  TYPES
	// ═══════════════════════════════════════
	{
		slug: 'types',
		title: 'TypeScript Types',
		description:
			'Import every public type — DatabaseConfig, IStore, ILiveQuery, and more — for full type safety.',
		category: 'Types & Config',
		order: 30,
		sections: [
			{
				heading: 'Schema types',
				apiTable: [
					{
						name: 'DBSchema',
						type: 'Record<string, StoreConfig>',
						description: 'Maps store names to their configuration'
					},
					{
						name: 'StoreConfig',
						type: 'object',
						description: 'keyPath, autoIncrement, indexes, and hooks for a store'
					},
					{
						name: 'StoreHooks<T>',
						type: 'interface',
						description:
							'Synchronous beforeAdd, afterAdd, beforePut, afterPut, beforeDelete, afterDelete callbacks'
					},
					{
						name: 'IndexConfig',
						type: 'object',
						description: 'keyPath, unique, multiEntry for an index'
					},
					{
						name: 'DatabaseConfig<T>',
						type: 'object',
						description:
							'Full config object passed to createDB and createReactiveDB, including crossTab'
					}
				]
			},
			{
				heading: 'Store & database types',
				apiTable: [
					{
						name: 'IStore<T>',
						type: 'interface',
						description: 'The store interface with CRUD, bulk, and query methods'
					},
					{
						name: 'IQueryBuilder<T>',
						type: 'interface',
						description: 'Chainable index filters plus limit, offset, toArray, first, count'
					},
					{
						name: 'Database<T>',
						type: 'type',
						description: 'Stores plus getRawDB, close, transaction, export, import'
					},
					{
						name: 'TransactionStores<T, K>',
						type: 'type',
						description: 'IStore instances mapped to the store names passed to transaction()'
					},
					{
						name: 'ExportedDatabase',
						type: 'Record<string, unknown[]>',
						description: 'Plain record arrays keyed by store name'
					},
					{
						name: 'ImportOptions',
						type: 'interface',
						description: '{ merge?: boolean }. Default true; false clears each store first'
					},
					{
						name: 'ReactiveStore<T>',
						type: 'class',
						description: 'Store with liveAll, liveGet, liveCount, and liveWhere'
					},
					{
						name: 'ReactiveDatabase<T>',
						type: 'type',
						description: 'Database with reactive stores, liveQuery, transaction, export, import'
					},
					{
						name: 'ReactiveTransactionStores<T, K>',
						type: 'type',
						description: 'ReactiveStore instances passed to a reactive transaction callback'
					}
				]
			},
			{
				heading: 'Reactive types',
				apiTable: [
					{
						name: 'ILiveQuery<T>',
						type: 'interface',
						description: 'current, loading, error, lastUpdatedAt, refresh(), destroy()'
					},
					{
						name: 'ILiveQueryBuilder<T>',
						type: 'interface',
						description: 'Chainable index filters whose terminals return ILiveQuery'
					},
					{
						name: 'ChangeEvent',
						type: 'interface',
						description: 'type: add | put | delete | clear | batch'
					},
					{
						name: 'ChangeType',
						type: 'union',
						description: "'add' | 'put' | 'delete' | 'clear' | 'batch'"
					},
					{
						name: 'ChangeSubscriber',
						type: 'function',
						description: '(event: ChangeEvent) => void'
					}
				]
			},
			{
				heading: 'Utility types',
				text: 'Helper types for working with records that may or may not have an id field.',
				code: {
					title: 'utility-types.ts',
					language: 'typescript',
					code: `import type { WithId, WithoutId } from 'svelte-idb';

interface User {
  id?: number;
  name: string;
  email: string;
}

// WithId<User> = { id: number; name: string; email: string; }
// WithoutId<User> = { name: string; email: string; }

function displayUser(user: WithId<User>) {
  console.log(\`#\${user.id}: \${user.name}\`);
}

function createUser(data: WithoutId<User>) {
  return db.users.add(data);
}`
				}
			},
			{
				heading: 'SSR types',
				apiTable: [
					{
						name: 'SSRStrategy',
						type: "'noop' | 'throw' | function",
						description: 'Controls behavior when IndexedDB is accessed server-side'
					}
				]
			}
		]
	},
	{
		slug: 'error-handling',
		title: 'Error Handling',
		description: 'Typed error classes that wrap native IndexedDB DOMExceptions.',
		category: 'Core API',
		order: 16,
		sections: [
			{
				heading: 'Error hierarchy',
				text: 'All errors extend the base IDBError class, which wraps native DOMException errors with better messages and context.',
				apiTable: [
					{
						name: 'IDBError',
						type: 'base',
						description: 'Base error. Any unrecognized IndexedDB error'
					},
					{
						name: 'IDBNotFoundError',
						type: 'extends IDBError',
						description: 'Store or index not found'
					},
					{
						name: 'IDBConstraintError',
						type: 'extends IDBError',
						description: 'Unique constraint violated (duplicate key)'
					},
					{
						name: 'IDBVersionError',
						type: 'extends IDBError',
						description: 'Version mismatch or downgrade attempted'
					},
					{
						name: 'IDBAbortError',
						type: 'extends IDBError',
						description: 'Transaction was aborted'
					},
					{ name: 'IDBTimeoutError', type: 'extends IDBError', description: 'Operation timed out' },
					{
						name: 'IDBDataCloneError',
						type: 'extends IDBError',
						description:
							'Value could not be cloned (e.g. passing Svelte reactive proxies without $state.snapshot())'
					}
				]
			},
			{
				heading: 'Catching errors',
				code: {
					title: 'error-handling.ts',
					language: 'typescript',
					code: `import {
  IDBConstraintError,
  IDBNotFoundError,
  IDBDataCloneError
} from 'svelte-idb';

try {
  await db.users.add({ id: 1, name: 'Alice' });
  await db.users.add({ id: 1, name: 'Bob' }); // duplicate!
} catch (error) {
  if (error instanceof IDBConstraintError) {
    console.error('Duplicate key:', error.key);
  } else if (error instanceof IDBNotFoundError) {
    console.error('Store missing:', error.storeName);
  } else if (error instanceof IDBDataCloneError) {
    console.error('Data could not be cloned:', error.message);
  } else {
    console.error('Unknown error:', error);
  }
}`
				}
			},
			{
				heading: 'Error properties',
				apiTable: [
					{
						name: 'message',
						type: 'string',
						description: 'Human-readable error message with context'
					},
					{
						name: 'cause',
						type: 'DOMException | undefined',
						description: 'The original native DOMException'
					},
					{
						name: 'name',
						type: 'string',
						description: 'Error class name (e.g. "IDBConstraintError")'
					}
				],
				note: 'IDBConstraintError also has a .key property, and IDBNotFoundError has a .storeName property.'
			}
		]
	},

	// ═══════════════════════════════════════
	//  ADVANCED
	// ═══════════════════════════════════════
	{
		slug: 'ssr-safety',
		title: 'SSR Safety',
		description: 'How svelte-idb safely handles server-side rendering without IndexedDB.',
		category: 'Core API',
		order: 14,
		sections: [
			{
				heading: 'How it works',
				text: 'IndexedDB only exists in browsers. When your SvelteKit app renders on the server, svelte-idb detects the server environment and returns safe no-op implementations instead of throwing errors. This means you can use createDB() and createReactiveDB() directly in your components without wrapping them in onMount or browser checks.'
			},
			{
				heading: 'SSR strategies',
				text: 'Configure the ssr option in your database config to control server-side behavior.',
				apiTable: [
					{
						name: "'noop'",
						type: 'default',
						description: 'Return safe defaults (empty arrays, 0, undefined) on server'
					},
					{
						name: "'throw'",
						type: 'strict',
						description: 'Throw an error if any IndexedDB operation runs on the server'
					},
					{
						name: 'function',
						type: 'custom',
						description: 'Call a custom function with the operation name'
					}
				]
			},
			{
				heading: 'Configuration',
				code: {
					title: 'ssr-config.ts',
					language: 'typescript',
					code: `// Default: silently returns safe values
const db = createReactiveDB({
  name: 'my-app',
  version: 1,
  ssr: 'noop', // default
  stores: { /* ... */ }
});

// Strict: throws errors on the server
const db2 = createReactiveDB({
  name: 'my-app',
  version: 1,
  ssr: 'throw',
  stores: { /* ... */ }
});

// Custom: log and continue
const db3 = createReactiveDB({
  name: 'my-app',
  version: 1,
  ssr: (operation) => {
    console.warn(\`SSR: \${operation} was called on the server\`);
  },
  stores: { /* ... */ }
});`
				}
			},
			{
				heading: 'SSR return values',
				text: 'When using the default "noop" strategy, operations return these safe defaults on the server:',
				apiTable: [
					{ name: 'add()', type: 'IDBValidKey', description: 'Returns 0' },
					{ name: 'put()', type: 'IDBValidKey', description: 'Returns 0' },
					{ name: 'addMany()', type: 'IDBValidKey[]', description: 'Returns []' },
					{ name: 'putMany()', type: 'IDBValidKey[]', description: 'Returns []' },
					{ name: 'get()', type: 'T | undefined', description: 'Returns undefined' },
					{ name: 'getAll()', type: 'T[]', description: 'Returns []' },
					{ name: 'delete()', type: 'void', description: 'Returns undefined' },
					{ name: 'deleteMany()', type: 'void', description: 'Returns undefined' },
					{ name: 'clear()', type: 'void', description: 'Returns undefined' },
					{ name: 'count()', type: 'number', description: 'Returns 0' },
					{
						name: 'transaction()',
						type: 'Promise<R>',
						description: 'Runs the callback with noop stores and resolves its return value'
					},
					{ name: 'export()', type: 'ExportedDatabase', description: 'Returns {}' },
					{ name: 'import()', type: 'void', description: 'Returns undefined' },
					{
						name: 'liveWhere()',
						type: 'ILiveQueryBuilder<T>',
						description:
							'Terminals return live queries with [], undefined, or 0 as their initial value'
					},
					{
						name: 'lastUpdatedAt',
						type: 'number',
						description: 'Returns 0 on SSR for all live queries'
					}
				],
				note: 'LiveQuery instances created on the server have loading: false, error: null, lastUpdatedAt: 0, and their initial value, and never subscribe or re-query. With ssr: "throw", store methods throw synchronously while transaction(), export(), and import() return rejected promises.'
			}
		]
	},
	{
		slug: 'schema-migrations',
		title: 'Schema & Migrations',
		description: 'How to evolve your database schema over time with versioned upgrades.',
		category: 'Core API',
		order: 15,
		sections: [
			{
				heading: 'Automatic schema management',
				text: 'svelte-idb automatically creates object stores and indexes based on your declarative schema. When you increment the version number and change the stores config, it applies the necessary changes during the onupgradeneeded event.'
			},
			{
				heading: 'Adding a new store',
				code: {
					title: 'migration-v2.ts',
					language: 'typescript',
					code: `const db = createDB({
  name: 'my-app',
  version: 2, // bumped from 1
  stores: {
    users: { keyPath: 'id', autoIncrement: true },
    // New store added in v2
    settings: { keyPath: 'key' }
  }
});`
				}
			},
			{
				heading: 'Adding indexes',
				code: {
					title: 'migration-indexes.ts',
					language: 'typescript',
					code: `const db = createDB({
  name: 'my-app',
  version: 3, // bumped
  stores: {
    users: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: {
        byEmail: { keyPath: 'email', unique: true },
        byRole: { keyPath: 'role', unique: false }
      }
    }
  }
});`
				}
			},
			{
				heading: 'Custom migrations',
				text: 'For complex migrations (data transforms, removing stores), use the onUpgrade callback.',
				code: {
					title: 'custom-migration.ts',
					language: 'typescript',
					code: `const db = createDB({
  name: 'my-app',
  version: 4,
  stores: {
    users: { keyPath: 'id', autoIncrement: true }
  },
  onUpgrade(db, oldVersion, newVersion, transaction) {
    if (oldVersion < 3) {
      // Remove an old store
      if (db.objectStoreNames.contains('legacy_data')) {
        db.deleteObjectStore('legacy_data');
      }
    }
    if (oldVersion < 4) {
      // Migrate data in existing store
      const store = transaction.objectStore('users');
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          const user = cursor.value;
          user.displayName = user.name; // add new field
          cursor.update(user);
          cursor.continue();
        }
      };
    }
  }
});`
				}
			}
		]
	},
	{
		slug: 'cross-tab',
		title: 'Cross-Tab Sync',
		description: 'Broadcast change notifications to other same-origin tabs.',
		category: 'Advanced',
		order: 42,
		sections: [
			{
				heading: 'Configuration',
				text: 'Cross-tab sync is on by default when BroadcastChannel exists. Set crossTab: false to opt out.',
				code: {
					title: 'cross-tab.ts',
					language: 'typescript',
					code: `// Default: broadcasts when BroadcastChannel is available
const db = createReactiveDB({
  name: 'my-app',
  version: 1,
  stores: { todos: { keyPath: 'id', autoIncrement: true } }
});

// Opt out of cross-tab notifications
const localOnly = createReactiveDB({
  name: 'my-app',
  version: 1,
  crossTab: false,
  stores: { todos: { keyPath: 'id', autoIncrement: true } }
});`
				},
				apiTable: [
					{
						name: 'crossTab',
						type: 'boolean',
						description: 'Broadcast local store changes to other same-origin tabs',
						required: false,
						default: 'true when BroadcastChannel exists'
					}
				]
			},
			{
				heading: 'How it works',
				text: 'createDB() opens a BroadcastChannel named "svelte-idb:" plus the database name. After a local mutation flushes, it posts the affected store names once per store. Other instances with the same database name receive the messages and enqueue local notifications for their own live queries. Received messages are not broadcast again, so there is no echo loop. close() and version changes close the channel.'
			},
			{
				heading: 'Limits and opting out',
				text: 'Only store names travel over the channel, not record data. Receiving tabs re-query IndexedDB to read the new values, and delivery happens in a later task than local notifications. Browsers without BroadcastChannel still run the core API normally; only cross-tab notification is skipped. Set crossTab: false when each tab should keep its own live queries isolated.'
			}
		]
	},
	{
		slug: 'export-import',
		title: 'Export & Import',
		description: 'Read all stores into plain objects and restore them with merge or replace.',
		category: 'Advanced',
		order: 43,
		sections: [
			{
				heading: 'Export',
				text: 'export() returns an ExportedDatabase, a plain object mapping each schema store name to an array of its records.',
				code: {
					title: 'export.ts',
					language: 'typescript',
					code: `const backup = await db.export();
// { users: [{ id: 1, name: 'Alice' }], posts: [] }

const json = JSON.stringify(backup);`
				}
			},
			{
				heading: 'Import',
				text: 'import() takes an ExportedDatabase and an optional ImportOptions object. By default merge is true, so rows are upserted with putMany(). With merge: false, each store is cleared first and then populated.',
				code: {
					title: 'import.ts',
					language: 'typescript',
					code: `await db.import(backup); // merge with existing rows
await db.import(JSON.parse(json), { merge: false }); // replace store contents`
				},
				apiTable: [
					{
						name: 'export()',
						type: 'Promise<ExportedDatabase>',
						description:
							'Reads every schema store inside one readonly transaction, so the result is a consistent snapshot'
					},
					{
						name: 'import(data, options?)',
						type: 'Promise<void>',
						description: 'Writes all payload stores inside one readwrite transaction'
					},
					{
						name: 'options.merge',
						type: 'boolean',
						description: 'True upserts rows; false clears the store before writing',
						required: false,
						default: 'true'
					}
				]
			},
			{
				heading: 'Caveats',
				text: 'Import runs as one transaction across every store present in the payload, so a failure rolls back all stores together. export() reads inside one readonly transaction, so concurrent writes cannot tear the snapshot. Unknown store names and non-array payloads are ignored. Store hooks and change notifications still fire because import uses clear() and putMany() inside the transaction.',
				note: 'Both createDB() and createReactiveDB() expose export() and import(). Active live queries refresh after an import.'
			}
		]
	},
	{
		slug: 'change-notifier',
		title: 'ChangeNotifier',
		description: 'The pub/sub system that powers reactive updates with microtask batching.',
		category: 'Advanced',
		order: 44,
		sections: [
			{
				heading: 'How it works',
				text: 'Every mutation (add, put, delete, clear) on a Store emits a change event through the ChangeNotifier. The notifier uses microtask batching. Multiple rapid mutations in the same execution context result in a single "batch" notification, preventing unnecessary re-queries.'
			},
			{
				heading: 'Batching example',
				text: 'Mutations started synchronously in the same turn (without awaiting between them) coalesce into a single batch notification, so subscribers re-query once.',
				code: {
					title: 'batching.ts',
					language: 'typescript',
					code: `// Unawaited adds started in one synchronous loop batch into one re-query
for (let i = 0; i < 100; i++) {
  void db.items.add({ name: \`Item \${i}\` });
}
// Sequential awaited adds do NOT batch: the microtask flush runs between
// IndexedDB tasks, so each awaited add triggers its own re-query.`
				},
				note: 'The batching uses queueMicrotask(), so the flush happens after all synchronous code in the current microtask completes. Use addMany() for a guaranteed single-transaction, single-notification batch.'
			},
			{
				heading: 'Architecture',
				text: 'The ChangeNotifier is a map of store names to subscriber sets. When a store mutation occurs, the store name is added to a pending set. On the next microtask, all pending stores are flushed and their subscribers notified with a "batch" event. When crossTab is enabled, locally originated store names are also posted to the BroadcastChannel.'
			}
		]
	},
	{
		slug: 'debug-mode',
		title: 'Debug Mode',
		description: 'Enable console logging to trace all IndexedDB operations.',
		category: 'Types & Config',
		order: 31,
		sections: [
			{
				heading: 'Enable debug mode',
				text: 'Set debug: true in your database configuration to log all store operations to the console.',
				code: {
					title: 'debug.ts',
					language: 'typescript',
					code: `const db = createReactiveDB({
  name: 'my-app',
  version: 1,
  debug: true, // enables logging
  stores: {
    users: { keyPath: 'id', autoIncrement: true }
  }
});

await db.users.add({ name: 'Alice' });
// Console: [svelte-idb] users.add { name: "Alice" }
// Console: [svelte-idb] users.add → key 1`
				}
			},
			{
				heading: 'What gets logged',
				apiTable: [
					{
						name: 'add(value)',
						type: 'input + key',
						description: 'Logs the value and the generated key'
					},
					{ name: 'put(value)', type: 'input + key', description: 'Logs the value and the key' },
					{ name: 'get(key)', type: 'key', description: 'Logs the key being retrieved' },
					{ name: 'getAll()', type: 'call', description: 'Logs that getAll was called' },
					{ name: 'delete(key)', type: 'key', description: 'Logs the key being deleted' },
					{ name: 'clear()', type: 'call', description: 'Logs that clear was called' },
					{ name: 'count()', type: 'call', description: 'Logs that count was called' }
				],
				note: 'Debug mode is disabled by default. Remember to turn it off in production!'
			}
		]
	},
	{
		slug: 'compatibility',
		title: 'Compatibility',
		description:
			'Check Svelte, browser, and IndexedDB requirements — and what CI actually exercises — before you install.',
		category: 'Advanced',
		order: 46,
		sections: [
			{
				heading: 'Package requirements',
				text: 'Svelte ^5.0.0 is the only peer dependency in package.json. The reactive entry point uses Svelte 5 runes, so it requires runes mode. The core entry point does not import Svelte.',
				apiTable: [
					{
						name: 'svelte',
						type: '^5.0.0',
						description: 'Peer dependency required by package.json'
					},
					{
						name: 'IndexedDB',
						type: 'browser API',
						description: 'Required for real database operations in the browser'
					},
					{
						name: 'BroadcastChannel',
						type: 'browser API',
						description: 'Required only for cross-tab notifications; core works without it'
					}
				]
			},
			{
				heading: 'Browsers and SSR',
				text: 'Any browser with IndexedDB can run the core and reactive APIs. Cross-tab sync additionally needs BroadcastChannel; when it is missing, createDB() skips the channel and the rest of the API still works. In Node or any environment without globalThis.indexedDB, createDB() and createReactiveDB() return SSR-safe no-op implementations.'
			},
			{
				heading: 'What CI tests',
				text: 'The GitHub Actions workflow runs on ubuntu-latest with Node 24. It installs Chromium with Playwright and runs check, package, test:browser, and test:ssr. test:browser exercises real IndexedDB in Chromium, and test:ssr runs in Node without an indexedDB global. Safari, Firefox, and older browser versions are not in the CI matrix.',
				note: 'To check your own target environment, run bun run test:browser and bun run test:ssr there.'
			}
		]
	},
	{
		slug: 'benchmarks',
		title: 'Benchmarks',
		description: 'Measured IndexedDB timings for svelte-idb, Dexie, and raw IndexedDB.',
		category: 'Advanced',
		order: 47,
		sections: [
			{
				heading: 'Methodology',
				text: 'The suite in tests/browser/benchmark.test.ts runs in Chromium via Playwright. Every scenario and library pair uses a fresh database with one "items" store and a "byStatus" secondary index. Timings use performance.now(). The tests assert correctness only, with no timing thresholds. They compare svelte-idb, Dexie 4.4.7, and raw IndexedDB.',
				note: 'Machine, browser version, and date: run bench with bun run bench on your own machine to get current numbers for your environment.'
			},
			{
				heading: 'Recorded run',
				text: 'These values are copied verbatim from one recorded run of bun run bench -- --reporter=verbose --silent=false:',
				code: {
					title: 'One recorded benchmark run',
					language: 'text',
					code: `| Scenario | svelte-idb | Dexie | raw IndexedDB |
| --- | --- | --- | --- |
| insert-one (avg of 50) | 0.386 ms/op | 0.758 ms/op | 0.284 ms/op |
| insert-many (1000 rows) | 68.80 ms | 82.00 ms | 83.30 ms |
| read-all (1000 rows) | 14.80 ms | 14.20 ms | 14.50 ms |
| indexed-read (where equals on secondary index, 1000 rows / 500 matches) | 18.00 ms | 14.70 ms | 32.00 ms |`
				}
			},
			{
				heading: 'Caveats',
				text: 'Three consecutive runs showed noticeable browser and IndexedDB timing variance. For example, insert-many for svelte-idb measured 73.60 / 80.90 / 68.80 ms, and raw read-all measured 14.30 / 26.50 / 14.50 ms. Treat these numbers as informational single-run measurements, not controlled performance claims. The live-update path (liveAll and liveWhere) is excluded because Dexie has no direct equivalent without its liveQuery adapter.'
			}
		]
	},
	{
		slug: 'migrating-from-dexie',
		title: 'Migrating from Dexie',
		description: 'API mapping from Dexie to svelte-idb, plus the remaining gaps.',
		category: 'Advanced',
		order: 48,
		sections: [
			{
				heading: 'Schema mapping',
				text: 'Dexie encodes a schema in a string DSL. svelte-idb uses an explicit object with named indexes.',
				code: {
					title: 'schema.ts',
					language: 'typescript',
					code: `// Dexie
const dexie = new Dexie('app');
dexie.version(1).stores({ todos: '++id, done, createdAt' });

// svelte-idb
import { createReactiveDB } from 'svelte-idb/svelte';

const db = createReactiveDB({
  name: 'app',
  version: 1,
  stores: {
    todos: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: {
        byDone: { keyPath: 'done' },
        byCreatedAt: { keyPath: 'createdAt' }
      }
    }
  }
});`
				}
			},
			{
				heading: 'API mapping',
				apiTable: [
					{
						name: 'table.add(value)',
						type: 'store.add(value)',
						description: 'Returns the generated key'
					},
					{
						name: 'table.put(value)',
						type: 'store.put(value)',
						description: 'Insert or replace'
					},
					{
						name: 'table.get(key)',
						type: 'store.get(key)',
						description: 'Read by primary key'
					},
					{
						name: 'table.toArray()',
						type: 'store.getAll()',
						description: 'Read all records'
					},
					{
						name: 'table.delete(key)',
						type: 'store.delete(key)',
						description: 'Delete by primary key'
					},
					{
						name: 'table.clear()',
						type: 'store.clear()',
						description: 'Remove all records'
					},
					{
						name: 'table.count()',
						type: 'store.count()',
						description: 'Count all records'
					},
					{
						name: 'table.bulkAdd(values)',
						type: 'store.addMany(values)',
						description: 'One atomic transaction, returns keys in input order'
					},
					{
						name: 'table.bulkPut(values)',
						type: 'store.putMany(values)',
						description: 'One atomic transaction, returns keys in input order'
					},
					{
						name: 'table.bulkDelete(keys)',
						type: 'store.deleteMany(keys)',
						description: 'One atomic transaction'
					},
					{
						name: 'table.where(idx).equals(v).toArray()',
						type: 'store.where(byIdx).equals(v).toArray()',
						description:
							'Chainable index builder with equals, ranges, anyOf, or, filter, distinct, orderBy, reverse, limit, and offset'
					},
					{
						name: 'liveQuery(() => table.toArray())',
						type: 'store.liveAll() / liveGet(key) / liveCount() / liveWhere(byIdx)',
						description:
							'Returns ILiveQuery with current, loading, error, lastUpdatedAt, refresh(), destroy()'
					},
					{
						name: 'db.transaction("rw", tables, fn)',
						type: 'db.transaction("readwrite", stores, callback)',
						description:
							'Explicit store list or every store when omitted, rollback on throw or request error'
					},
					{
						name: 'table.hook("creating" / "updating" / "deleting", fn)',
						type: 'StoreConfig.hooks',
						description:
							'beforeAdd, afterAdd, beforePut, afterPut, beforeDelete, afterDelete (sync or async, per-store or global)'
					}
				]
			},
			{
				heading: 'Indexed and live queries',
				text: 'Chainable where() queries now exist on both core and reactive stores, and reactive indexed queries are available through liveWhere().',
				code: {
					title: 'queries.ts',
					language: 'typescript',
					code: `// One-shot indexed read
const adults = await db.users.where('byAge').aboveOrEqual(18).toArray();

// Reactive indexed read
const liveAdults = db.users.liveWhere('byAge').aboveOrEqual(18).toArray();`
				}
			},
			{
				heading: 'Entity mapping',
				text: 'Set entityClass in a store config to revive reads as class instances. Instances are created with Object.create on the class prototype and filled with the stored fields, so your constructor never runs on read. Writes store plain data as usual. get(), getAll(), where() queries, and live queries all return instances.',
				code: {
					title: 'entity.ts',
					language: 'typescript',
					code: `class Todo {
  id?: number;
  title = '';
  get label() {
    return this.title.toUpperCase();
  }
}

const db = createReactiveDB({
  name: 'my-app',
  version: 1,
  stores: {
    todos: { keyPath: 'id', autoIncrement: true, entityClass: Todo }
  }
});

const todo = await db.todos.get(1); // Todo instance with .label`
				}
			},
			{
				heading: 'Sync and collaboration',
				text: 'svelte-idb has no sync, auth, or collaboration story of its own, and no Dexie Cloud equivalent ships today. The optional svelte-idb-sync package is in planning and will live outside the zero-dependency core. Until it ships, syncing server state is your application code.',
				note: 'For a SvelteKit app using local storage, CRUD, indexed reads, transactions, and live queries, svelte-idb is a direct fit. Apps that need hosted sync, auth, or collaboration today should stay on Dexie Cloud or PowerSync.'
			}
		]
	}
];

// ─── Helper Functions ─────────────────────────────────────────

export function getDocBySlug(slug: string): DocPage | undefined {
	return docs.find((d) => d.slug === slug);
}

export function getCategories(): DocCategory[] {
	const categoryMap = new Map<string, DocPage[]>();
	const categoryOrder = new Map<string, number>();

	for (const doc of docs) {
		if (!categoryMap.has(doc.category)) {
			categoryMap.set(doc.category, []);
			categoryOrder.set(doc.category, doc.order);
		} else {
			categoryOrder.set(doc.category, Math.min(categoryOrder.get(doc.category)!, doc.order));
		}
		categoryMap.get(doc.category)!.push(doc);
	}

	const categories: DocCategory[] = [];
	for (const [name, pages] of categoryMap) {
		categories.push({
			name,
			order: categoryOrder.get(name)!,
			pages: pages.sort((a, b) => a.order - b.order)
		});
	}

	return categories.sort((a, b) => a.order - b.order);
}

export function getAllSlugs(): string[] {
	return docs.map((d) => d.slug);
}

export function getAdjacentDocs(slug: string): { prev?: DocPage; next?: DocPage } {
	const sorted = docs.sort((a, b) => a.order - b.order);
	const index = sorted.findIndex((d) => d.slug === slug);
	return {
		prev: index > 0 ? sorted[index - 1] : undefined,
		next: index < sorted.length - 1 ? sorted[index + 1] : undefined
	};
}
