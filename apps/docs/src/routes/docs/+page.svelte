<script lang="ts">
	import { getCategories } from './docs-data.js';
	import { Separator } from '$ui/components/ui/separator/index.js';

	const categories = getCategories();

	function slugify(name: string): string {
		return name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
	}
</script>

<svelte:head>
	<title>Documentation — svelte-idb</title>
	<meta
		name="description"
		content="Learn how to use svelte-idb with comprehensive guides, tutorials, and API reference."
	/>
	<meta property="og:title" content="svelte-idb Documentation" />
	<meta
		property="og:description"
		content="Complete documentation and guides for building IndexedDB apps with Svelte 5."
	/>
</svelte:head>

<article class="animate-in duration-300 fade-in">
	<header>
		<p class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Documentation</p>
		<h1 class="mb-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
			svelte-idb docs
		</h1>
		<p class="max-w-2xl text-lg text-muted-foreground">
			Zero-dependency, SSR-safe IndexedDB for Svelte 5. Start with installation, then work through
			the reactive layer and core API.
		</p>
	</header>

	{#each categories as category, i (category.name)}
		{#if i > 0}
			<Separator class="my-10 bg-border" />
		{/if}
		{@const catId = `cat-${slugify(category.name)}`}
		<section class="flex flex-col gap-5" aria-labelledby={catId}>
			<h2 id={catId} class="text-xl font-bold text-foreground">
				{category.name}
			</h2>
			<ul class="flex flex-col gap-1">
				{#each category.pages as doc (doc.slug)}
					<li>
						<a
							href="/docs/{doc.slug}"
							class="block rounded-lg px-3 py-2 underline-offset-4 transition-colors hover:bg-muted/60 hover:underline active:opacity-80"
						>
							<span class="block text-sm font-semibold text-foreground">{doc.title}</span>
							<span class="mt-0.5 block text-sm text-muted-foreground">{doc.description}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</article>
