/**
 * svelte-idb — Change Notifier
 *
 * Pub/sub system for mutation events with microtask batching.
 * When a store is mutated, subscribers are notified on the next microtask,
 * preventing excessive re-queries during batch operations.
 * Optionally broadcasts affected store names to other same-origin tabs.
 */

import type { ChangeEvent, ChangeSubscriber } from './types.js';

interface CrossTabMessage {
	storeName: string;
}

export class ChangeNotifier {
	private subscribers = new Map<string, Set<ChangeSubscriber>>();
	private pendingStores = new Set<string>();
	private broadcastStores = new Set<string>();
	private scheduled = false;
	private channel?: BroadcastChannel;

	/**
	 * Subscribe to change events for a specific store.
	 * @returns An unsubscribe function.
	 */
	subscribe(storeName: string, callback: ChangeSubscriber): () => void {
		if (!this.subscribers.has(storeName)) {
			this.subscribers.set(storeName, new Set());
		}

		const subs = this.subscribers.get(storeName)!;
		subs.add(callback);

		return () => {
			subs.delete(callback);
			if (subs.size === 0) {
				this.subscribers.delete(storeName);
			}
		};
	}

	/**
	 * Notify that a store was mutated.
	 * Notifications are batched via microtask to coalesce rapid mutations.
	 */
	notify(storeName: string, _event: ChangeEvent): void {
		this.enqueue(storeName, true);
	}

	/** Enable cross-tab broadcasting on the given channel name. */
	enableCrossTab(channelName: string): void {
		if (typeof BroadcastChannel === 'undefined') return;
		this.disableCrossTab();

		let channel: BroadcastChannel;
		try {
			channel = new BroadcastChannel(channelName);
		} catch {
			// Cross-tab is best-effort; continue without it.
			return;
		}
		channel.onmessage = (event: MessageEvent<CrossTabMessage>) => {
			const storeName = event.data?.storeName;
			if (typeof storeName === 'string') {
				this.enqueue(storeName, false);
			}
		};
		this.channel = channel;
	}

	/** Close the cross-tab channel and stop broadcasting. */
	disableCrossTab(): void {
		this.channel?.close();
		this.channel = undefined;
		this.broadcastStores.clear();
	}

	private enqueue(storeName: string, broadcast: boolean): void {
		this.pendingStores.add(storeName);
		if (broadcast) {
			this.broadcastStores.add(storeName);
		}

		if (!this.scheduled) {
			this.scheduled = true;
			queueMicrotask(() => this.flush());
		}
	}

	/**
	 * Flush pending notifications — fires all subscribers once per affected store
	 * and broadcasts locally-originated changes to other tabs.
	 */
	private flush(): void {
		const stores = new Set(this.pendingStores);
		const broadcast = new Set(this.broadcastStores);
		this.pendingStores.clear();
		this.broadcastStores.clear();
		this.scheduled = false;

		for (const storeName of stores) {
			const subs = this.subscribers.get(storeName);
			if (subs) {
				const batchEvent: ChangeEvent = { type: 'batch' };
				for (const callback of subs) {
					try {
						callback(batchEvent);
					} catch {
						// Subscriber errors should never break the notification loop
					}
				}
			}
		}

		if (this.channel) {
			for (const storeName of broadcast) {
				try {
					this.channel.postMessage({ storeName } satisfies CrossTabMessage);
				} catch {
					// Ignore closed or detached channels.
				}
			}
		}
	}

	/** Returns the number of active subscribers for a store (for testing). */
	subscriberCount(storeName: string): number {
		return this.subscribers.get(storeName)?.size ?? 0;
	}
}
