/**
 * svelte-idb — Schema Manager
 *
 * Translates the declarative StoreConfig schema into imperative
 * IndexedDB `onupgradeneeded` operations.
 */

import type { DBSchema, StoreConfig, DatabaseConfig } from './types.js';

function keyPathEquals(a: string | string[] | null, b: string | string[]): boolean {
	if (Array.isArray(a) || Array.isArray(b)) {
		return (
			Array.isArray(a) &&
			Array.isArray(b) &&
			a.length === b.length &&
			a.every((part, i) => part === b[i])
		);
	}
	return a === b;
}

/**
 * Apply the schema definition inside an `onupgradeneeded` handler.
 * Creates or updates object stores and their indexes.
 */
export function applySchema<TSchema extends DBSchema>(
	db: IDBDatabase,
	transaction: IDBTransaction,
	config: DatabaseConfig<TSchema>
): void {
	const stores = config.stores;

	for (const [storeName, storeConfig] of Object.entries(stores) as [string, StoreConfig][]) {
		let objectStore: IDBObjectStore;

		// Create the store if it doesn't exist
		if (!db.objectStoreNames.contains(storeName)) {
			objectStore = db.createObjectStore(storeName, {
				keyPath: storeConfig.keyPath,
				autoIncrement: storeConfig.autoIncrement ?? false
			});
		} else {
			objectStore = transaction.objectStore(storeName);
		}

		// Create indexes; recreate any whose definition changed since last version.
		if (storeConfig.indexes) {
			for (const [indexName, indexConfig] of Object.entries(storeConfig.indexes)) {
				if (objectStore.indexNames.contains(indexName)) {
					const existing = objectStore.index(indexName);
					const sameKeyPath = keyPathEquals(existing.keyPath, indexConfig.keyPath);
					const sameUnique = existing.unique === (indexConfig.unique ?? false);
					const sameMultiEntry = existing.multiEntry === (indexConfig.multiEntry ?? false);
					if (sameKeyPath && sameUnique && sameMultiEntry) continue;
					objectStore.deleteIndex(indexName);
				}

				objectStore.createIndex(indexName, indexConfig.keyPath, {
					unique: indexConfig.unique ?? false,
					multiEntry: indexConfig.multiEntry ?? false
				});
			}
		}
	}
}
