<script lang="ts">
	import { page } from '$app/state';
	import { getCategories } from '../docs-data.js';
	import { Book, ChevronRight } from '@lucide/svelte';

	// Static per-instance id (desktop vs mobile sheet mounts) — hydration-stable.
	const { filterId = 'docs-filter' } = $props<{ filterId?: string }>();

	const categories = getCategories();

	let currentSlug = $derived(page.params.slug ?? '');
	let isDocsIndex = $derived(page.url.pathname === '/docs');
	let filterQuery = $state('');

	const visibleCategories = $derived.by(() => {
		const q = filterQuery.trim().toLowerCase();
		if (!q) return categories;
		return categories
			.map((category) => ({
				...category,
				pages: category.pages.filter(
					(doc) =>
						doc.title.toLowerCase().includes(q) ||
						doc.slug.toLowerCase().includes(q) ||
						doc.description.toLowerCase().includes(q)
				)
			}))
			.filter((category) => category.pages.length > 0);
	});
</script>

<nav class="flex flex-col gap-6">
	<a
		href="/docs"
		aria-current={isDocsIndex ? 'page' : undefined}
		class="flex min-h-11 items-center gap-2 px-3 text-lg font-bold text-foreground hover:text-sky-400"
	>
		<Book size={20} class="text-sky-400" />
		Documentation
	</a>

	<div>
		<label for={filterId} class="sr-only">Filter documentation pages</label>
		<input
			id={filterId}
			type="search"
			inputmode="search"
			enterkeyhint="search"
			autocapitalize="off"
			autocomplete="off"
			spellcheck="false"
			bind:value={filterQuery}
			placeholder="Filter docs…"
			class="min-h-11 w-full rounded-md border border-border bg-card px-3 text-base text-foreground/80 placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-9 sm:min-h-0 sm:text-xs"
		/>
	</div>

	{#each visibleCategories as category (category.name)}
		<div>
			<p class="mb-2 px-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
				{category.name}
			</p>
			<ul class="flex flex-col gap-0.5">
				{#each category.pages as doc (doc.slug)}
					<li>
						<a
							href="/docs/{doc.slug}"
							aria-current={currentSlug === doc.slug ? 'page' : undefined}
							class="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-sky-500/20 {currentSlug ===
							doc.slug
								? 'bg-sky-500/10 font-medium text-sky-400 hover:bg-sky-500/20 hover:text-sky-300'
								: 'text-muted-foreground hover:bg-sky-500/20 hover:text-foreground'}"
						>
							{#if currentSlug === doc.slug}
								<ChevronRight size={14} class="text-sky-400" />
							{/if}
							<span>{doc.title}</span>
						</a>
					</li>
				{/each}
			</ul>
		</div>
	{:else}
		<p class="px-3 text-sm text-muted-foreground">No pages match “{filterQuery}”.</p>
	{/each}
</nav>
