<script lang="ts">
	import type { ApiItem } from '../docs-data.js';

	let { items }: { items: ApiItem[] } = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card [scrollbar-gutter:stable]"
	tabindex="0"
	role="region"
	aria-label="API reference table"
>
	<table class="w-full min-w-[600px] text-left text-sm">
		<thead>
			<tr class="border-b border-border bg-muted/50">
				<th class="px-3 py-3 font-semibold text-foreground/80 sm:px-4">Name</th>
				<th class="px-3 py-3 font-semibold text-foreground/80 sm:px-4">Type</th>
				<th class="px-3 py-3 font-semibold text-foreground/80 sm:px-4">Description</th>
			</tr>
		</thead>
		<tbody>
			{#each items as item, i (item.name)}
				<tr
					class="border-b border-border transition-colors hover:bg-muted/30 {i % 2 === 0
						? 'bg-muted/10'
						: ''}"
				>
					<td class="px-3 py-3 sm:px-4">
						<code class="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-sky-400"
							>{item.name}</code
						>
						{#if item.required}
							<span class="ml-1.5 text-xs text-red-400">*</span>
						{/if}
					</td>
					<td class="px-3 py-3 sm:px-4">
						<code class="font-mono text-xs text-foreground/80">{item.type}</code>
					</td>
					<td class="px-3 py-3 text-muted-foreground sm:px-4">
						{item.description}
						{#if item.default}
							<span class="ml-1 text-xs text-muted-foreground"
								>(default: <code class="text-muted-foreground">{item.default}</code>)</span
							>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
