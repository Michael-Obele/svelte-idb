<script lang="ts">
	import { Button } from '$ui/components/ui/button/index.js';
	import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '$ui/components/ui/sheet/index.js';
	import DocSidebar from '$components/doc-sidebar.svelte';
	import { Menu, ArrowLeft } from '@lucide/svelte';
	import { page } from '$app/state';

	const { children } = $props();

	let mobileNavOpen = $state(false);

	// Close the mobile sheet whenever the route changes.
	$effect(() => {
		// Track the pathname so this re-runs on navigation.
		page.url.pathname;
		mobileNavOpen = false;
	});
</script>

<div class="flex min-h-screen bg-background">
	<!-- Desktop sidebar -->
	<aside class="hidden w-72 shrink-0 border-r border-border bg-card/40 lg:block">
		<div
			class="sticky top-0 h-screen overflow-y-auto overscroll-contain px-4 py-6 [scrollbar-gutter:stable]"
		>
			<div class="mb-6 px-3">
				<a href="/docs" class="flex items-center gap-3 transition-opacity hover:opacity-80">
					<img src="/favicon-database.svg" alt="svelte-idb" class="h-8 w-8" />
					<span class="font-bold text-foreground">svelte-idb docs</span>
				</a>
			</div>
			<DocSidebar filterId="docs-filter-desktop" />
		</div>
	</aside>

	<!-- Main content -->
	<main class="min-w-0 flex-1">
		<!-- Mobile hamburger: in-flow sticky row (not fixed) -->
		<div class="sticky top-4 z-40 px-6 pt-4 lg:hidden">
			<Sheet bind:open={mobileNavOpen}>
				<SheetTrigger>
					{#snippet child({ props })}
						<Button
							variant="outline"
							size="icon"
							aria-label="Open navigation"
							class="border-border bg-card/90 text-foreground/80 backdrop-blur-sm"
							{...props}
						>
							<Menu size={18} />
						</Button>
					{/snippet}
				</SheetTrigger>
				<SheetContent side="left" class="w-72 border-border bg-card p-0">
					<SheetTitle class="sr-only">Documentation Navigation</SheetTitle>
					<div class="h-full overflow-y-auto overscroll-contain px-4 py-6">
						<div class="mb-6 px-3">
							<a href="/docs" class="flex items-center gap-3 transition-opacity hover:opacity-80">
								<img src="/favicon-database.svg" alt="svelte-idb" class="h-8 w-8" />
								<span class="font-bold text-foreground">svelte-idb docs</span>
							</a>
						</div>
						<DocSidebar filterId="docs-filter-mobile" />
					</div>
				</SheetContent>
			</Sheet>
		</div>

		<div class="mx-auto max-w-4xl px-6 py-8 lg:px-8 lg:py-12 xl:px-12">
			<div class="mb-6 flex justify-start">
				<a
					href="/"
					class="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline active:opacity-80"
				>
					<ArrowLeft size={14} />
					Back to Home
				</a>
			</div>
			{@render children()}

			<footer
				class="mt-16 flex flex-col items-center justify-between gap-4 border-t border-border py-10 text-xs text-muted-foreground sm:flex-row"
			>
				<div class="flex items-center gap-1.5">
					Built for Svelte 5 by <a
						href="https://github.com/Michael-Obele"
						class="text-muted-foreground underline decoration-border underline-offset-4 hover:text-sky-400 hover:decoration-sky-400"
						>Michael Obele</a
					>
				</div>
				<nav class="flex items-center gap-6">
					<a
						href="/"
						class="underline-offset-4 transition-colors hover:text-foreground/80 hover:underline active:opacity-80"
						>Home</a
					>
					<a
						href="/docs"
						class="underline-offset-4 transition-colors hover:text-foreground/80 hover:underline active:opacity-80"
						>Documentation</a
					>
					<a
						href="https://github.com/Michael-Obele/svelte-idb"
						class="underline-offset-4 transition-colors hover:text-foreground/80 hover:underline active:opacity-80"
						target="_blank"
						rel="noopener noreferrer">GitHub</a
					>
				</nav>
			</footer>
		</div>
	</main>
</div>
