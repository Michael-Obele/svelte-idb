<script lang="ts">
	import { Separator } from '$ui/components/ui/separator/index.js';
	import { Button } from '$ui/components/ui/button/index.js';
	import CodeBlock from '$components/code-block.svelte';
	import ApiTable from '$components/api-table.svelte';
	import { ArrowLeft, ArrowRight, Info } from '@lucide/svelte';

	let { data } = $props();

	function slugify(heading: string): string {
		return heading
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
	}
</script>

<svelte:head>
	<title>{data.doc.title} — svelte-idb docs</title>
	<meta name="description" content={data.doc.description} />
	<meta property="og:title" content={data.doc.title} />
	<meta property="og:description" content={data.doc.description} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="svelte-idb Documentation" />
	<meta name="twitter:card" content="summary" />
	<meta name="twitter:title" content={data.doc.title} />
	<meta name="twitter:description" content={data.doc.description} />
	<meta name="keywords" content="IndexedDB, Svelte, SvelteKit, database, tutorial, docs" />
</svelte:head>

<article class="animate-in duration-300 fade-in">
	<!-- Header -->
	<header>
		<p class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
			{data.doc.category}
		</p>
		<h1
			class="mb-3 text-3xl font-bold tracking-tight [overflow-wrap:anywhere] text-foreground sm:text-4xl"
		>
			{data.doc.title}
		</h1>
		<p class="text-lg text-muted-foreground">
			{data.doc.description}
		</p>
	</header>

	<Separator class="mt-10 mb-10 bg-border" />

	{#if data.doc.sections.length >= 4}
		<nav aria-label="On this page" class="mb-10">
			<p class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">On this page</p>
			<ul class="flex flex-col gap-2">
				{#each data.doc.sections as section (section.heading)}
					<li>
						<a
							href="#{slugify(section.heading)}"
							class="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline active:opacity-80"
						>
							{section.heading}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{/if}

	<!-- Content sections -->
	<div class="flex flex-col gap-10">
		{#each data.doc.sections as section, i (i)}
			<section id={slugify(section.heading)} class="flex scroll-mt-24 flex-col gap-5">
				<h2 class="text-2xl font-bold text-foreground">
					{section.heading}
				</h2>

				{#if section.text}
					<p class="leading-relaxed text-muted-foreground">
						{section.text}
					</p>
				{/if}

				{#if section.apiTable}
					<ApiTable items={section.apiTable} />
				{/if}

				{#if section.code}
					<CodeBlock
						code={section.code.code}
						title={section.code.title}
						language={section.code.language}
					/>
				{/if}

				{#if section.note}
					<div class="flex gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 px-4 py-3">
						<Info size={18} class="mt-0.5 shrink-0 text-sky-400" />
						<p class="text-sm leading-relaxed text-foreground/80">
							{section.note}
						</p>
					</div>
				{/if}
			</section>
		{/each}
	</div>

	<!-- Navigation -->
	<Separator class="mt-10 mb-10 bg-border" />

	<nav class="grid grid-cols-2 gap-4 md:flex md:items-center md:justify-between">
		{#if data.prev}
			<Button
				href="/docs/{data.prev.slug}"
				class="group col-span-1 flex h-auto flex-col items-start justify-center gap-1 rounded-lg border border-border bg-muted/50 px-4 py-3 text-left transition-all hover:border-ring hover:bg-muted md:col-auto md:flex-row md:items-center md:gap-3"
			>
				<ArrowLeft
					size={16}
					class="text-muted-foreground transition-transform group-hover:-translate-x-1 group-focus-visible:-translate-x-1"
				/>
				<div class="flex flex-col">
					<span class="text-xs font-medium tracking-wider text-muted-foreground uppercase"
						>Previous · {data.prev.category}</span
					>
					<span class="line-clamp-2 text-sm font-semibold text-foreground">{data.prev.title}</span>
				</div>
			</Button>
		{:else}
			<div></div>
		{/if}

		{#if data.next}
			<Button
				href="/docs/{data.next.slug}"
				class="group col-span-1 flex h-auto flex-col items-end justify-center gap-1 rounded-lg border border-border bg-muted/50 px-4 py-3 text-right transition-all hover:border-ring hover:bg-muted md:col-auto md:flex-row-reverse md:items-center md:gap-3"
			>
				<ArrowRight
					size={16}
					class="text-muted-foreground transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1"
				/>
				<div class="flex flex-col">
					<span class="text-xs font-medium tracking-wider text-muted-foreground uppercase"
						>Next · {data.next.category}</span
					>
					<span class="line-clamp-2 text-sm font-semibold text-foreground">{data.next.title}</span>
				</div>
			</Button>
		{/if}
	</nav>
</article>
