<script lang="ts">
	import { Check, Copy } from '@lucide/svelte';
	import CodeBlock from 'shiki-block-svelte';
	import type { BundledLanguage } from 'shiki';
	import { onDestroy } from 'svelte';

	let {
		code,
		title = '',
		language = 'typescript'
	}: { code: string; title?: string; language?: string } = $props();

	// Map common language aliases to shiki lang identifiers
	const langMap: Record<string, BundledLanguage> = {
		typescript: 'typescript',
		ts: 'typescript',
		javascript: 'javascript',
		js: 'javascript',
		svelte: 'svelte',
		bash: 'bash',
		shell: 'bash',
		json: 'json',
		html: 'html',
		css: 'css'
	};

	let lang: BundledLanguage = $derived(langMap[language] ?? 'typescript');
	const lineCount = $derived(code.split('\n').length);
	const minHeight = $derived(`${lineCount * 1.422 + 3}rem`);
	let copied = $state(false);
	let copyFailed = $state(false);
	let copying = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;

	onDestroy(() => {
		if (copyTimer) clearTimeout(copyTimer);
	});

	async function copyCode() {
		if (copying) return;
		copying = true;
		copied = false;
		copyFailed = false;
		if (copyTimer) clearTimeout(copyTimer);
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
		} catch {
			// Fallback: select the code in a temporary textarea and copy.
			let ta: HTMLTextAreaElement | null = null;
			try {
				ta = document.createElement('textarea');
				ta.value = code;
				ta.style.position = 'fixed';
				ta.style.opacity = '0';
				document.body.appendChild(ta);
				ta.select();
				const ok = document.execCommand('copy');
				if (ok) {
					copied = true;
				} else {
					copyFailed = true;
				}
			} catch {
				copyFailed = true;
			} finally {
				ta?.remove();
			}
		} finally {
			copying = false;
			if (copied) {
				copyTimer = setTimeout(() => (copied = false), 2000);
			}
		}
	}
</script>

<div
	class="group relative overflow-hidden rounded-xl border border-border bg-card shadow-lg"
>
	{#if title}
		<div
			class="flex items-center justify-between border-b border-border bg-card px-4 py-3"
		>
			<span class="ml-4 font-mono text-xs text-muted-foreground">{title}</span>
			<button
				class="flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground opacity-70 transition-all group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-muted hover:text-foreground/80 focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-50 [@media(hover:none)]:opacity-100"
				onclick={copyCode}
				disabled={copying}
				aria-label="Copy code"
			>
				{#if copied}
					<Check size={14} />
					<span>Copied</span>
				{:else}
					<Copy size={14} />
					<span>Copy</span>
				{/if}
			</button>
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="shiki-wrapper overflow-x-auto overscroll-x-contain p-6"
		tabindex="0"
		role="region"
		aria-label={title ? `Code block: ${title}` : 'Code block'}
		style="min-height: {minHeight}"
	>
		<CodeBlock {lang} theme="github-dark" {code} />
	</div>
	<!-- Polite live status for copy feedback -->
	<span class="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</span>
	{#if copyFailed}
		<p role="alert" class="border-t border-border px-4 py-3 text-xs text-red-400">
			Copy failed — select the code above and copy it manually.
		</p>
	{/if}
</div>

<style>
	.shiki-wrapper :global(pre) {
		margin: 0;
		padding: 0;
		background: transparent !important;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.875rem;
		line-height: 1.625;
	}
	.shiki-wrapper :global(code) {
		font-family: 'JetBrains Mono', monospace;
	}
	.shiki-wrapper :global(.shiki) {
		background: transparent !important;
	}
</style>
