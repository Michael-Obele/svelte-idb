/**
 * svelte-idb — LiveQuery<T>
 *
 * The core reactive primitive. Wraps an async query function
 * and keeps its result up to date via Svelte 5 $state runes.
 *
 * Must live in a .svelte.ts file to get runes compilation.
 */

import type { ChangeNotifier } from '../core/change-notifier.js';
import type { ILiveQuery } from '../core/types.js';
import { isBrowser } from '../utils/ssr.js';

/** @public */
export class LiveQuery<T> implements ILiveQuery<T> {
	current = $state<T>() as T;
	loading = $state(true);
	error = $state<Error | null>(null);
	lastUpdatedAt = $state<number>(0);

	private queryFn: () => Promise<T>;
	private unsubscribers: (() => void)[] = [];
	private destroyed = false;
	private runCount = 0;

	constructor(
		queryFn: () => Promise<T>,
		storeNames: string[],
		notifier: ChangeNotifier,
		initialValue: T
	) {
		this.queryFn = queryFn;
		this.current = initialValue;

		// SSR: return initial value, no subscription
		if (!isBrowser()) {
			this.loading = false;
			return;
		}

		// Subscribe to change notifications for each store
		for (const storeName of storeNames) {
			const unsub = notifier.subscribe(storeName, () => {
				this.requery();
			});
			this.unsubscribers.push(unsub);
		}

		// Initial query
		this.requery();
	}

	private async requery(): Promise<void> {
		if (this.destroyed) return;
		// Only the latest run may mutate state; stale runs must not clear loading.
		const run = ++this.runCount;

		try {
			this.loading = true;
			const result = await this.queryFn();
			if (this.destroyed || run !== this.runCount) return;
			this.current = result;
			this.error = null;
			this.lastUpdatedAt = Date.now();
		} catch (e) {
			if (this.destroyed || run !== this.runCount) return;
			this.error = e instanceof Error ? e : new Error(String(e));
		} finally {
			if (!this.destroyed && run === this.runCount) {
				this.loading = false;
			}
		}
	}

	async refresh(): Promise<void> {
		if (!isBrowser()) return;
		await this.requery();
	}

	destroy(): void {
		this.destroyed = true;
		this.runCount += 1;
		for (const unsub of this.unsubscribers) {
			unsub();
		}
		this.unsubscribers = [];
	}
}
