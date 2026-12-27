<script lang="ts">
	import { createReactiveDB } from 'svelte-idb/svelte/index.js';
	import type { ILiveQuery } from 'svelte-idb/index.js';
	import { Button } from '$ui/components/ui/button/index.js';
	import { Badge } from '$ui/components/ui/badge/index.js';
	import { Input } from '$ui/components/ui/input/index.js';
	import { Textarea } from '$ui/components/ui/textarea/index.js';
	import {
		Card,
		CardContent,
		CardHeader,
		CardTitle,
		CardDescription
	} from '$ui/components/ui/card/index.js';
	import { Tabs, TabsContent, TabsList, TabsTrigger } from '$ui/components/ui/tabs/index.js';
	import CodeBlockShiki from 'shiki-block-svelte';
	import { cn } from '$ui/utils.js';
	import { onDestroy, tick } from 'svelte';
	import { slide, scale, fade } from 'svelte/transition';
	import {
		Zap,
		ShieldCheck,
		Sparkles,
		Braces,
		Trash2,
		Heart,
		ExternalLink,
		BookOpen,
		ArrowRight,
		Copy,
		Check,
		Database,
		RefreshCw,
		Eye,
		Search,
		Pin,
		LayoutGrid,
		Pencil,
		Save,
		X
	} from '@lucide/svelte';

	let { data } = $props();

	interface Note {
		id?: number;
		title: string;
		content: string;
		color: string;
		pinned?: boolean;
		createdAt: number;
	}

	const db = createReactiveDB({
		name: 'svelte-idb-demo-notes',
		version: 1,
		stores: {
			notes: {
				keyPath: 'id',
				autoIncrement: true
			}
		}
	});

	const notes = db.notes.liveAll() as unknown as ILiveQuery<Note[]>;

	// Respect reduced-motion for JS-driven transitions.
	const prefersReducedMotion =
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const motionDuration = (duration: number) => (prefersReducedMotion ? 0 : duration);

	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	let undoTimer: ReturnType<typeof setTimeout> | undefined;

	onDestroy(() => {
		if (copyTimer) clearTimeout(copyTimer);
		if (undoTimer) clearTimeout(undoTimer);
		notes.destroy();
		void db.close();
	});

	// App State
	let searchQuery = $state('');
	let isFocused = $state(false);
	let demoError = $state<string | null>(null);
	let statusMessage = $state('');
	let saving = $state(false);
	let undoSnapshot = $state<Note[] | null>(null);
	let undoMessage = $state('');
	let searchInputEl = $state<HTMLInputElement | null>(null);
	let notesHeadingEl = $state<HTMLElement | null>(null);
	let composerFormEl = $state<HTMLFormElement | null>(null);
	let newTitleEl = $state<HTMLInputElement | null>(null);
	let newContentEl = $state<HTMLTextAreaElement | null>(null);

	// Form State
	let newTitle = $state('');
	let newContent = $state('');
	let selectedColor = $state('#38BDF8');
	let isNewPinned = $state(false);

	const colors = [
		{ value: '#38BDF8', label: 'Idea' },
		{ value: '#F97316', label: 'Work' },
		{ value: '#22C55E', label: 'Personal' },
		{ value: '#A855F7', label: 'Journal' },
		{ value: '#EC4899', label: 'Important' }
	];

	// Derived State
	const filteredNotes = $derived(
		(notes.current || [])
			.filter((note) => {
				if (!searchQuery) return true;
				const q = searchQuery.toLowerCase();
				return note.title?.toLowerCase().includes(q) || note.content?.toLowerCase().includes(q);
			})
			.sort((a, b) => {
				// Sort by pinned (true first), then by date (newest first)
				if (a.pinned === b.pinned) {
					return b.createdAt - a.createdAt;
				}
				return a.pinned ? -1 : 1;
			})
	);

	function toErrorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
	}

	function scheduleUndoClear() {
		if (undoTimer) clearTimeout(undoTimer);
		undoTimer = setTimeout(() => {
			undoSnapshot = null;
			undoMessage = '';
		}, 8000);
	}

	async function addNote(e?: Event) {
		if (e) e.preventDefault();
		if (saving) return;
		const title = newTitle.trim();
		const content = newContent.trim();
		if (!title && !content) return;

		saving = true;
		demoError = null;
		try {
			await db.notes.add({
				title,
				content,
				color: selectedColor,
				pinned: isNewPinned,
				createdAt: Date.now()
			});

			newTitle = '';
			newContent = '';
			isNewPinned = false;
			searchQuery = '';
			isFocused = true;
			statusMessage = 'Note added';
			await tick();
			if (newContentEl) newContentEl.style.height = 'auto';
			newContentEl?.focus();
		} catch (error) {
			// Preserve the draft so the user can retry.
			demoError = toErrorMessage(error);
		} finally {
			saving = false;
		}
	}

	async function togglePin(note: Note) {
		if (note.id === undefined) return;
		demoError = null;
		try {
			// Create a copy to update
			const updated = { ...note, pinned: !note.pinned };
			await db.notes.put(updated);
			statusMessage = updated.pinned ? 'Note pinned' : 'Note unpinned';
		} catch (error) {
			demoError = toErrorMessage(error);
		}
	}

	async function deleteNote(id: number) {
		const snapshot = (notes.current || []).find((note) => note.id === id);
		demoError = null;
		try {
			await db.notes.delete(id);
			if (snapshot) {
				undoSnapshot = [{ ...snapshot }];
				undoMessage = 'Note deleted';
				scheduleUndoClear();
			}
			statusMessage = 'Note deleted';
			await tick();
			notesHeadingEl?.focus();
		} catch (error) {
			demoError = toErrorMessage(error);
		}
	}

	async function clearAll() {
		const snapshot = [...(notes.current || [])].map((note) => ({ ...note }));
		if (snapshot.length === 0) return;
		demoError = null;
		try {
			await db.notes.clear();
			undoSnapshot = snapshot;
			undoMessage = 'All notes cleared';
			scheduleUndoClear();
			statusMessage = 'All notes cleared';
			await tick();
			notesHeadingEl?.focus();
		} catch (error) {
			demoError = toErrorMessage(error);
		}
	}

	async function undoDelete() {
		if (!undoSnapshot || undoSnapshot.length === 0) return;
		const snapshot = undoSnapshot;
		demoError = null;
		try {
			for (const note of snapshot) {
				await db.notes.put({ ...note });
			}
			if (undoTimer) clearTimeout(undoTimer);
			undoSnapshot = null;
			undoMessage = '';
			statusMessage = snapshot.length === 1 ? 'Note restored' : 'Notes restored';
		} catch (error) {
			demoError = toErrorMessage(error);
		}
	}

	function discardDraft() {
		if (saving) return;
		newTitle = '';
		newContent = '';
		selectedColor = '#38BDF8';
		isNewPinned = false;
		isFocused = false;
		void tick().then(() => {
			if (newContentEl) newContentEl.style.height = 'auto';
			newContentEl?.focus();
		});
	}

	function handleComposerClick(event: MouseEvent) {
		const target = event.target as HTMLElement;
		if (target.closest('button, a, input, select, textarea')) return;
		isFocused = true;
		void tick().then(() => newContentEl?.focus());
	}

	function handleComposerBlur(event: FocusEvent) {
		const next = event.relatedTarget as Node | null;
		if (composerFormEl && next && composerFormEl.contains(next)) return;
		if (!newTitle && !newContent) {
			isFocused = false;
			if (newContentEl) newContentEl.style.height = 'auto';
		}
	}

	// Only bounce Tab-driven focus to the title; mouse clicks stay in the textarea.
	let contentTabPending = false;

	function handleContentFocus() {
		if (isFocused) return;
		isFocused = true;
		if (!contentTabPending) return;
		contentTabPending = false;
		void tick().then(() => newTitleEl?.focus());
	}

	function handleContentKeydown(event: KeyboardEvent) {
		if (event.key === 'Tab') contentTabPending = true;
	}

	function handleTitleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void tick().then(() => newContentEl?.focus());
		}
	}

	function handleContentInput() {
		const el = newContentEl;
		if (!el) return;
		el.style.height = 'auto';
		// Cap growth at roughly 8 rows (8 × 28px).
		el.style.height = `${Math.min(el.scrollHeight, 8 * 28)}px`;
	}

	// Edit State
	let editingNote = $state<Note | null>(null);
	let editTitle = $state('');
	let editContent = $state('');
	let editOriginalTitle = $state('');
	let editOriginalContent = $state('');
	let confirmDiscard = $state(false);
	const isEditDirty = $derived(
		editingNote !== null && (editTitle !== editOriginalTitle || editContent !== editOriginalContent)
	);
	let returnFocusTo: HTMLElement | null = null;
	let editTitleInput = $state<HTMLInputElement | null>(null);
	let modalEl = $state<HTMLElement | null>(null);

	function openEdit(note: Note) {
		returnFocusTo =
			typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		editingNote = note;
		editTitle = note.title;
		editContent = note.content;
		editOriginalTitle = note.title;
		editOriginalContent = note.content;
		confirmDiscard = false;
	}

	function cancelEdit() {
		editingNote = null;
		editTitle = '';
		editContent = '';
		editOriginalTitle = '';
		editOriginalContent = '';
		confirmDiscard = false;
		const opener = returnFocusTo;
		returnFocusTo = null;
		opener?.focus();
	}

	function requestCancelEdit() {
		if (saving) return;
		if (isEditDirty && !confirmDiscard) {
			confirmDiscard = true;
			return;
		}
		cancelEdit();
	}

	// Autofocus the title field when the modal opens.
	$effect(() => {
		if (editingNote && editTitleInput) {
			editTitleInput.focus();
		}
	});

	// Keep Tab focus inside the modal.
	function handleModalKeydown(event: KeyboardEvent) {
		if (event.key !== 'Tab' || !modalEl) return;
		const focusable = Array.from(
			modalEl.querySelectorAll<HTMLElement>(
				'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
			)
		).filter((el) => el.offsetParent !== null || el === document.activeElement);
		if (focusable.length === 0) return;
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && editingNote) {
			requestCancelEdit();
		}
	}

	async function saveEdit() {
		if (!editingNote || !editingNote.id || saving) return;
		saving = true;
		demoError = null;
		try {
			const updatedNote = {
				...editingNote,
				title: editTitle.trim(),
				content: editContent.trim()
				// Keep original fields
			};

			await db.notes.put(updatedNote);
			statusMessage = 'Note saved';
			cancelEdit();
		} catch (error) {
			// Preserve the modal and its draft so the user can retry.
			demoError = toErrorMessage(error);
		} finally {
			saving = false;
		}
	}

	let copied = $state(false);
	let copyFailed = $state(false);
	let copyingInstall = $state(false);
	const installCommand = 'npm i svelte-idb';
	async function copyInstall() {
		if (copyingInstall) return;
		copyingInstall = true;
		copied = false;
		copyFailed = false;
		if (copyTimer) clearTimeout(copyTimer);
		try {
			await navigator.clipboard.writeText(installCommand);
			copied = true;
		} catch {
			let ta: HTMLTextAreaElement | null = null;
			try {
				ta = document.createElement('textarea');
				ta.value = installCommand;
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
			copyingInstall = false;
			if (copied) {
				copyTimer = setTimeout(() => (copied = false), 2000);
			}
		}
	}

	const features = [
		{
			icon: Zap,
			title: 'Transactions',
			description: 'Atomic multi-store writes with automatic rollback on failure.'
		},
		{
			icon: ShieldCheck,
			title: 'SSR-safe runes core',
			description: 'Built on $state and $derived with safe defaults during SvelteKit SSR.'
		},
		{
			icon: Sparkles,
			title: 'Reactive indexed queries',
			description: 'liveWhere(index) keeps filtered and range-queried results up to date.'
		},
		{
			icon: Braces,
			title: 'Bulk ops + hooks',
			description: 'addMany, putMany and deleteMany plus synchronous before/after hooks.'
		},
		{
			icon: RefreshCw,
			title: 'Cross-tab sync',
			description: 'BroadcastChannel notifications keep same-origin tabs in sync.'
		},
		{
			icon: Database,
			title: 'Export / import',
			description: 'Read all stores into plain objects and restore with merge or replace.'
		}
	];

	const codeReactive = `import { createReactiveDB } from 'svelte-idb/svelte';

const db = createReactiveDB({
  name: 'my-app',
  version: 1,
  stores: {
    todos: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: { byDone: { keyPath: 'done' } }
    }
  }
});

// Live queries — auto-update on mutations
const todos = db.todos.liveAll();
const open = db.todos.liveWhere('byDone').equals(false).toArray();

await db.transaction('readwrite', ['todos'], async (tx) => {
  await tx.todos.add({ text: 'Hello', done: false });
});
// todos.current & open.current update automatically!`;

	const codeCore = `import { createDB } from 'svelte-idb';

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
    }
  }
});

await db.users.add({ name: 'Alice', email: 'alice@example.com' });
const keys = await db.users.addMany([
  { name: 'Bob', email: 'bob@example.com' },
  { name: 'Cara', email: 'cara@example.com' }
]);
const user = await db.users.get(1);
const all = await db.users.getAll();`;

	const codeSchema = `import { createReactiveDB } from 'svelte-idb/svelte';

// Full schema with indexes and migrations
const db = createReactiveDB({
  name: 'blog',
  version: 2,
  stores: {
    posts: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: {
        byAuthor: { keyPath: 'authorId' },
        bySlug: { keyPath: 'slug', unique: true }
      }
    },
    comments: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: {
        byPost: { keyPath: 'postId' }
      }
    }
  },
  onUpgrade(db, oldVersion) {
    if (oldVersion < 2) {
      // Custom migration logic
    }
  }
});`;

	const codeMinHeight = (code: string) => `${code.split('\n').length * 1.422 + 3}rem`;
	const reactiveMinHeight = codeMinHeight(codeReactive);
	const coreMinHeight = codeMinHeight(codeCore);
	const schemaMinHeight = codeMinHeight(codeSchema);

	const skeletonHeights = [160, 220, 140, 260, 180, 200];
</script>

<svelte:head>
	<title>svelte-idb — Zero-dependency, SSR-safe IndexedDB wrapper for Svelte 5</title>
	<meta
		name="description"
		content="Zero-dependency, SSR-safe, Svelte 5 runes-native IndexedDB wrapper with live queries and TypeScript support."
	/>
	<meta property="og:title" content="svelte-idb — Zero-dependency IndexedDB wrapper for Svelte 5" />
	<meta
		property="og:description"
		content="Build Svelte apps with powerful, type-safe IndexedDB support. Live queries, reactive updates, and TypeScript."
	/>
	<meta property="og:type" content="website" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="svelte-idb" />
	<meta
		name="twitter:description"
		content="A modern IndexedDB wrapper for Svelte 5 with live reactive queries and zero dependencies."
	/>
	<meta
		name="keywords"
		content="IndexedDB, Svelte, SvelteKit, database, TypeScript, runes, browser storage"
	/>
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<link rel="canonical" href="https://idb.svelte-apps.me" />
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
	<link
		href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
		rel="stylesheet"
	/>
</svelte:head>

<svelte:window onkeydown={handleWindowKeydown} />

<main class="mx-auto max-w-6xl px-6 py-10 md:py-16">
	<!-- ═══ HERO ═══ -->
	<header class="mb-16 flex flex-col items-center gap-5 text-center md:mb-24">
		<a
			href="https://github.com/Michael-Obele/svelte-idb/releases/tag/svelte-idb-v{data.npmVersion}"
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex min-h-11 items-center rounded-full border border-sky-500/20 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-400 underline-offset-4 hover:underline active:opacity-80"
		>
			v{data.npmVersion} — Now Available<span class="sr-only"> (opens in new tab)</span>
		</a>

		<div>
			<img src="/favicon-database.svg" alt="svelte-idb logo" class="h-24 w-24 md:h-28 md:w-28" />
		</div>

		<h1 class="max-w-3xl text-6xl font-bold tracking-tight text-foreground md:text-7xl">
			svelte-idb
		</h1>
		<p class="max-w-2xl text-xl leading-relaxed text-muted-foreground">
			Zero-dependency, SSR-safe IndexedDB wrapper built for
			<span class="font-semibold text-foreground">Svelte 5 runes</span>. Live queries that update
			automatically.
		</p>

		<div class="flex flex-wrap items-center justify-center gap-3">
			<Button
				href="/docs"
				size="lg"
				class="w-full gap-2 bg-sky-500 text-background hover:bg-sky-400 sm:w-auto"
			>
				<BookOpen size={18} />
				Documentation
				<ArrowRight size={16} />
			</Button>
			<Button
				href="https://github.com/Michael-Obele/svelte-idb"
				target="_blank"
				rel="noopener"
				variant="ghost"
				size="lg"
				class="w-full gap-2 text-foreground/80 hover:bg-muted hover:text-foreground sm:w-auto"
			>
				<ExternalLink size={18} />
				GitHub
			</Button>
			<Button
				variant="secondary"
				size="sm"
				class="w-full gap-2 border-border bg-muted font-mono text-foreground hover:bg-accent sm:w-auto"
				onclick={copyInstall}
				disabled={copyingInstall}
				aria-label="Copy install command"
			>
				<Copy size={14} />
				npm i svelte-idb
			</Button>
			{#if copied}
				<span class="inline-flex items-center gap-1 text-sm text-emerald-400">
					<Check size={14} />
					Copied
				</span>
			{/if}
			{#if copyFailed}
				<span role="alert" class="text-sm text-red-400">
					Copy failed — select the command and copy it manually.
				</span>
			{/if}
			<span class="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</span>
		</div>
	</header>

	<!-- ═══ FEATURES ═══ -->
	<section class="mb-16 md:mb-24">
		<div class="mb-10 text-center">
			<h2 class="mb-2 text-3xl font-bold text-foreground md:text-4xl">Why svelte-idb?</h2>
			<p class="text-muted-foreground">
				Svelte 5 runes live queries over IndexedDB, with no runtime dependencies.
			</p>
		</div>
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
			{#each features as feature (feature.title)}
				<Card class="border-border bg-muted/50">
					<CardHeader>
						<div
							class="mb-2 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card/80"
						>
							<feature.icon size={20} class="text-sky-400" strokeWidth={2} />
						</div>
						<CardTitle class="text-base text-foreground">{feature.title}</CardTitle>
					</CardHeader>
					<CardContent>
						<CardDescription class="text-muted-foreground">{feature.description}</CardDescription>
					</CardContent>
				</Card>
			{/each}
		</div>
	</section>

	<!-- ═══ CODE EXAMPLES ═══ -->
	<section class="mb-16 md:mb-24">
		<div class="mb-10 text-center">
			<h2 class="mb-2 text-3xl font-bold text-foreground md:text-4xl">Simple, Powerful API</h2>
			<p class="text-muted-foreground">
				Three examples: reactive live queries, the core API, and schema &amp; migrations.
			</p>
		</div>

		<Tabs value="reactive" class="w-full">
			<TabsList
				class="-mt-[3px] mb-[21px] h-auto w-full max-w-full justify-start overflow-x-auto border-b border-border bg-transparent p-0 py-[3px]"
			>
				<TabsTrigger
					value="reactive"
					class="shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-4 py-3 whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=active]:border-sky-400 data-[state=active]:bg-transparent data-[state=active]:text-sky-400 data-[state=active]:shadow-none"
				>
					<Eye size={14} class="mr-2" />
					svelte-idb/svelte — Reactive
				</TabsTrigger>
				<TabsTrigger
					value="core"
					class="shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-4 py-3 whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=active]:border-sky-400 data-[state=active]:bg-transparent data-[state=active]:text-sky-400 data-[state=active]:shadow-none"
				>
					<Database size={14} class="mr-2" />
					svelte-idb — Core
				</TabsTrigger>
				<TabsTrigger
					value="schema"
					class="shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-4 py-3 whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=active]:border-sky-400 data-[state=active]:bg-transparent data-[state=active]:text-sky-400 data-[state=active]:shadow-none"
				>
					<Braces size={14} class="mr-2" />
					Schema &amp; migrations
				</TabsTrigger>
			</TabsList>

			<TabsContent value="reactive">
				<div class="overflow-hidden rounded-xl border border-border bg-card shadow-lg">
					<div class="flex items-center gap-2 border-b border-border bg-card px-4 py-3">
						<span class="ml-4 font-mono text-xs text-muted-foreground">+page.svelte</span>
					</div>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div
						class="shiki-wrapper overflow-x-auto overscroll-x-contain p-6"
						tabindex="0"
						role="region"
						aria-label="Code block: +page.svelte"
						style="min-height: {reactiveMinHeight}"
					>
						<CodeBlockShiki lang="typescript" theme="github-dark" code={codeReactive} />
					</div>
				</div>
			</TabsContent>

			<TabsContent value="core">
				<div class="overflow-hidden rounded-xl border border-border bg-card shadow-lg">
					<div class="flex items-center gap-2 border-b border-border bg-card px-4 py-3">
						<span class="ml-4 font-mono text-xs text-muted-foreground">database.ts</span>
					</div>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div
						class="shiki-wrapper overflow-x-auto overscroll-x-contain p-6"
						tabindex="0"
						role="region"
						aria-label="Code block: database.ts"
						style="min-height: {coreMinHeight}"
					>
						<CodeBlockShiki lang="typescript" theme="github-dark" code={codeCore} />
					</div>
				</div>
			</TabsContent>

			<TabsContent value="schema">
				<div class="overflow-hidden rounded-xl border border-border bg-card shadow-lg">
					<div class="flex items-center gap-2 border-b border-border bg-card px-4 py-3">
						<span class="ml-4 font-mono text-xs text-muted-foreground">schema.ts</span>
					</div>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div
						class="shiki-wrapper overflow-x-auto overscroll-x-contain p-6"
						tabindex="0"
						role="region"
						aria-label="Code block: schema.ts"
						style="min-height: {schemaMinHeight}"
					>
						<CodeBlockShiki lang="typescript" theme="github-dark" code={codeSchema} />
					</div>
				</div>
			</TabsContent>
		</Tabs>

		<div class="mt-6 text-center">
			<Button href="/docs/quick-start" variant="link" class="gap-2 text-sky-400 hover:text-sky-300">
				See full examples in the docs
				<ArrowRight size={14} />
			</Button>
		</div>
	</section>

	<!-- ═══ INTERACTIVE DEMO ═══ -->
	<section class="mb-16 scroll-mt-20 md:mb-24" id="demo">
		<div class="mb-10 flex flex-col items-center gap-4 text-center">
			<h2 class="text-3xl font-bold tracking-tight text-foreground md:text-4xl">
				Interactive Playground
			</h2>
			<p class="max-w-lg text-muted-foreground">Try it: add, pin, search — then reload the page.</p>
		</div>

		<!-- ─── Interactive Demo — Redesigned ─── -->
		<div class="mx-auto max-w-4xl overflow-clip rounded-xl border border-border bg-card shadow-lg">
			<div aria-live="polite" role="status" class="sr-only">{statusMessage}</div>
			<!-- ─── Dashboard Header ─── -->
			<div
				class="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-background px-4 py-3 sm:px-6"
			>
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400 ring-1 ring-sky-500/20"
					>
						<Sparkles size={16} />
					</div>
					<div class="min-w-0">
						<h3
							bind:this={notesHeadingEl}
							tabindex="-1"
							class="text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
						>
							My Notes
						</h3>
					</div>
				</div>

				<div class="flex min-w-0 flex-1 items-center justify-end gap-3 sm:flex-none">
					<div class="relative min-w-0 flex-1 sm:w-48 sm:flex-none">
						<Search
							class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
							size={14}
						/>
						<label for="notes-search" class="sr-only">Search notes</label>
						<Input
							id="notes-search"
							bind:ref={searchInputEl}
							type="search"
							inputmode="search"
							enterkeyhint="search"
							autocapitalize="off"
							autocomplete="off"
							spellcheck="false"
							placeholder="Search..."
							bind:value={searchQuery}
							class="min-h-11 rounded-md border-border bg-card pl-8 text-base text-foreground/80 placeholder:text-muted-foreground sm:h-8 sm:min-h-0 sm:text-xs"
						/>
					</div>
					<Badge
						variant="outline"
						class="h-8 shrink-0 border-border bg-card font-mono text-xs whitespace-nowrap text-muted-foreground"
					>
						{#if notes.loading}
							Loading…
						{:else}
							{filteredNotes.length} notes
						{/if}
					</Badge>
				</div>
			</div>

			{#if demoError && !editingNote}
				<div
					role="alert"
					class="flex items-center gap-3 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300 sm:px-6"
				>
					<span class="min-w-0 flex-1">{demoError}</span>
					<button
						type="button"
						aria-label="Dismiss error"
						class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-red-300 hover:bg-red-500/20 hover:text-red-200"
						onclick={() => (demoError = null)}
					>
						<X size={14} />
					</button>
				</div>
			{/if}

			<div class="min-h-[500px] bg-background p-4 sm:p-6">
				<!-- ─── Quick Add Bar ─── -->
				<div class="mx-auto mb-8 max-w-xl">
					<!-- Clicking the composer container focuses the real textarea; keyboard users tab straight to it. -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class={cn(
							'group relative cursor-text overflow-hidden rounded-xl border bg-card shadow-lg transition-colors focus-within:outline-2 focus-within:outline-ring',
							isFocused
								? 'border-sky-500/40 ring-4 ring-sky-500/10'
								: 'border-border hover:border-ring'
						)}
						onclick={handleComposerClick}
					>
						<form
							bind:this={composerFormEl}
							onsubmit={addNote}
							onfocusout={handleComposerBlur}
							class="relative z-10"
						>
							{#if isFocused || newTitle || newContent}
								<input
									bind:this={newTitleEl}
									type="text"
									aria-label="Note title"
									enterkeyhint="next"
									bind:value={newTitle}
									placeholder="Title"
									class="w-full bg-transparent px-4 py-3 text-base font-medium text-foreground placeholder:text-muted-foreground focus:outline-none"
									onfocus={() => (isFocused = true)}
									onkeydown={handleTitleKeydown}
								/>
							{/if}

							<textarea
								bind:this={newContentEl}
								aria-label="Note content"
								bind:value={newContent}
								placeholder="Take a note…"
								rows={isFocused ? 3 : 1}
								class={cn(
									'w-full resize-none bg-transparent px-4 text-base leading-relaxed text-foreground/80 placeholder:text-muted-foreground focus:outline-none md:text-sm',
									isFocused ? 'pb-3' : 'min-h-11 py-3'
								)}
								onfocus={handleContentFocus}
								onkeydown={handleContentKeydown}
								oninput={handleContentInput}
							></textarea>

							{#if isFocused || newTitle || newContent}
								<div
									in:slide={{ duration: motionDuration(150) }}
									class="flex flex-wrap items-center justify-between gap-y-2 border-t border-border bg-card/50 px-3 py-2"
								>
									<div class="flex min-w-0 flex-wrap items-center gap-4">
										<div class="flex gap-1">
											{#each colors as color (color.value)}
												<button
													type="button"
													aria-label="{color.label} color"
													aria-pressed={selectedColor === color.value}
													class={cn(
														'group flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full transition-all hover:scale-110',
														selectedColor === color.value &&
															'ring-2 ring-ring ring-offset-2 ring-offset-background'
													)}
													onclick={() => (selectedColor = color.value)}
													title={color.label}
												>
													<div
														class="h-4 w-4 rounded-full border border-white/10 shadow-sm"
														style="background-color: {color.value}"
													></div>
												</button>
											{/each}
										</div>
										<button
											type="button"
											aria-pressed={isNewPinned}
											class={cn(
												'flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors',
												isNewPinned
													? 'bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 hover:text-sky-300'
													: 'text-muted-foreground hover:bg-muted hover:text-foreground'
											)}
											onclick={() => (isNewPinned = !isNewPinned)}
										>
											<Pin size={14} class={isNewPinned ? 'fill-current' : ''} />
											{isNewPinned ? 'Pinned' : 'Pin'}
										</button>
									</div>

									<div class="flex items-center gap-2">
										<Button
											type="button"
											variant="ghost"
											size="sm"
											class="min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground lg:min-h-8"
											onclick={discardDraft}
											disabled={saving}
										>
											Discard
										</Button>
										<Button
											type="submit"
											size="sm"
											aria-busy={saving}
											class="min-h-11 gap-1.5 rounded-md bg-sky-500 px-4 text-xs font-medium text-background hover:bg-sky-400 disabled:opacity-50 lg:min-h-8"
											disabled={saving || (!newContent.trim() && !newTitle.trim())}
										>
											{saving ? 'Saving…' : 'Add Note'}
										</Button>
									</div>
								</div>
							{/if}
						</form>
					</div>
				</div>

				<!-- ─── Notes Grid ─── -->
				{#if notes.loading}
					<div aria-busy="true" class="columns-1 gap-4 space-y-4 sm:columns-2 lg:columns-3">
						<span class="sr-only">Loading notes</span>
						{#each skeletonHeights as height, i (i)}
							<div
								aria-hidden="true"
								class="animate-pulse break-inside-avoid rounded-xl border border-border bg-muted/20"
								style="height: {height}px"
							></div>
						{/each}
					</div>
				{:else if notes.error}
					<div
						role="alert"
						class="flex flex-col items-center justify-center gap-3 py-20 text-center"
					>
						<p class="max-w-md text-base font-medium text-red-300">
							Couldn’t load your notes: {notes.error.message}
						</p>
						<Button
							variant="outline"
							size="sm"
							class="cursor-pointer border-border bg-card text-foreground hover:bg-muted"
							onclick={() => void notes.refresh()}
						>
							Retry
						</Button>
					</div>
				{:else if filteredNotes.length === 0}
					<div class="flex flex-col items-center justify-center py-20 text-center">
						<div class="mb-4 rounded-xl border border-border bg-card/50 p-4">
							{#if searchQuery}
								<Search size={24} class="text-muted-foreground" />
							{:else}
								<LayoutGrid size={24} class="text-muted-foreground" />
							{/if}
						</div>
						<p class="text-base font-medium text-muted-foreground">
							{searchQuery
								? `No notes matching "${searchQuery}"`
								: 'Your personal knowledge base is empty'}
						</p>
						<p class="mt-1 text-xs text-muted-foreground">
							{searchQuery ? 'Try a different keyword' : 'Start by adding a quick note above'}
						</p>
						{#if searchQuery}
							<button
								type="button"
								class="mt-4 flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-sky-400 underline-offset-4 hover:text-sky-300 hover:underline active:opacity-80"
								onclick={() => {
									searchQuery = '';
									void tick().then(() => searchInputEl?.focus());
								}}
							>
								Clear search
							</button>
						{/if}
					</div>
				{:else}
					<div class="columns-1 gap-4 space-y-4 sm:columns-2 lg:columns-3">
						{#each filteredNotes as note (note.id)}
							<div
								in:scale={{ duration: motionDuration(200), start: 0.98 }}
								class={cn(
									'group break-inside-avoid overflow-hidden rounded-xl border bg-card shadow-sm transition-colors',
									note.pinned ? 'border-sky-500/20' : 'border-border hover:border-ring'
								)}
							>
								<!-- Label Stripe -->
								<div
									class="h-1 w-full"
									style="background-color: {note.color}; opacity: {note.pinned ? 0.8 : 0.5}"
								></div>

								<div class="p-4">
									<div class="mb-3 flex min-w-0 items-start justify-between gap-3">
										<h4 class="line-clamp-2 min-w-0 text-sm font-semibold text-foreground">
											{#if note.title}
												<!-- Search Highlighting -->
												{#if searchQuery}
													{@const parts = note.title.split(
														new RegExp(
															`(${searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
															'gi'
														)
													)}
													{#each parts as part, i (i)}
														{#if part.toLowerCase() === searchQuery.toLowerCase()}
															<span class="rounded-[2px] bg-yellow-500/20 text-yellow-200"
																>{part}</span
															>
														{:else}
															{part}
														{/if}
													{/each}
												{:else}
													{note.title}
												{/if}
											{:else}
												<span class="text-muted-foreground italic">Untitled</span>
											{/if}
										</h4>

										<!-- Actions (visible on touch, hover, and keyboard focus) -->
										<div
											class="-mt-1 -mr-2 flex items-center opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
										>
											<button
												type="button"
												aria-pressed={note.pinned ? true : false}
												aria-label="{note.pinned ? 'Unpin note' : 'Pin note'}{note.title
													? `: ${note.title}`
													: ''}"
												class={cn(
													'flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md p-1.5 transition-colors',
													note.pinned
														? 'text-sky-400 hover:bg-sky-500/20 hover:text-sky-300'
														: 'text-muted-foreground hover:bg-muted hover:text-foreground'
												)}
												onclick={() => togglePin(note)}
												title={note.pinned ? 'Unpin' : 'Pin'}
											>
												<Pin size={14} class={note.pinned ? 'fill-current' : ''} />
											</button>
											<button
												type="button"
												aria-label="Edit note{note.title ? `: ${note.title}` : ''}"
												class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
												onclick={() => openEdit(note)}
												title="Edit"
											>
												<Pencil size={14} />
											</button>
											<button
												type="button"
												aria-label="Delete note{note.title ? `: ${note.title}` : ''}"
												class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400"
												onclick={() => deleteNote(note.id!)}
												title="Delete"
											>
												<Trash2 size={14} />
											</button>
										</div>
									</div>

									<p
										class="text-xs leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground"
									>
										{#if searchQuery && note.content}
											{@const parts = note.content.split(
												new RegExp(`(${searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
											)}
											{#each parts as part, i (i)}
												{#if part.toLowerCase() === searchQuery.toLowerCase()}
													<span class="rounded-[2px] bg-yellow-500/20 text-yellow-200">{part}</span>
												{:else}
													{part}
												{/if}
											{/each}
										{:else}
											{note.content}
										{/if}
									</p>

									<div class="mt-4 flex items-center justify-between">
										<Badge
											variant="secondary"
											class="h-6 border-none bg-muted px-1.5 text-xs text-muted-foreground"
										>
											{colors.find((c) => c.value === note.color)?.label}
										</Badge>
										<span class="font-mono text-xs text-muted-foreground">
											{new Date(note.createdAt).toLocaleDateString(undefined, {
												month: 'short',
												day: 'numeric'
											})}
										</span>
									</div>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Footer Stats / Undo status bar -->
			{#if undoSnapshot || (notes.current || []).length > 0}
				<div
					class="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-2 sm:px-6"
				>
					<div class="flex min-h-11 items-center gap-3">
						{#if undoSnapshot}
							<span class="text-xs text-muted-foreground">{undoMessage}</span>
							<button
								type="button"
								class="flex min-h-11 cursor-pointer items-center rounded-md px-2 text-xs font-medium text-sky-400 underline-offset-4 hover:text-sky-300 hover:underline active:opacity-80"
								onclick={undoDelete}
							>
								Undo
							</button>
						{/if}
					</div>
					{#if (notes.current || []).length > 0}
						<button
							type="button"
							aria-label="Clear all notes"
							class="flex min-h-11 cursor-pointer items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-red-400 focus-visible:text-red-400"
							onclick={clearAll}
						>
							<Trash2 size={14} />
							Clear All
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</section>

	<!-- ═══ CTA ═══ -->
	<section
		class="mb-16 rounded-xl border border-border bg-muted/80 p-6 text-center sm:p-10 md:mb-24"
	>
		<h2 class="mb-3 text-3xl font-bold text-foreground md:text-4xl">Ready to get started?</h2>
		<p class="mb-6 text-muted-foreground">
			Read the docs, explore examples, and start building with svelte-idb.
		</p>
		<div class="flex flex-wrap items-center justify-center gap-3">
			<Button
				href="/docs"
				size="lg"
				class="w-full gap-2 bg-sky-500 text-background hover:bg-sky-400 sm:w-auto"
			>
				<BookOpen size={18} />
				Documentation
			</Button>
			<a
				href="/docs/quick-start"
				class="inline-flex min-h-11 w-full items-center justify-center gap-2 px-3 text-sky-400 underline-offset-4 hover:text-sky-300 hover:underline active:opacity-80 sm:w-auto"
			>
				Quick Start
				<ArrowRight size={14} />
			</a>
		</div>
	</section>

	<!-- ═══ FOOTER ═══ -->
	<footer
		class="flex flex-col items-center justify-center gap-4 border-t border-border px-6 py-12 text-sm text-muted-foreground"
	>
		<div class="flex items-center gap-1">
			Built with <Heart size={14} class="fill-red-500 text-red-500" /> for the Svelte community.
		</div>
		<nav class="flex items-center gap-6">
			<a
				href="/docs"
				class="underline-offset-4 transition-colors hover:text-foreground hover:underline active:opacity-80"
				>Documentation</a
			>
			<a
				href="https://github.com/Michael-Obele/svelte-idb"
				class="underline-offset-4 transition-colors hover:text-foreground hover:underline active:opacity-80"
				target="_blank"
				rel="noopener noreferrer">GitHub</a
			>
		</nav>
	</footer>
	<!-- Edit Modal -->
	{#if editingNote}
		<div
			class="fixed inset-0 z-50 flex overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
			transition:fade={{ duration: motionDuration(200) }}
		>
			<div
				bind:this={modalEl}
				onkeydown={handleModalKeydown}
				class="m-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl border border-border bg-background shadow-lg"
				transition:scale={{ duration: motionDuration(200), start: 0.95 }}
				role="dialog"
				tabindex="-1"
				aria-modal="true"
				aria-labelledby="edit-note-title"
			>
				<form
					onsubmit={(event) => {
						event.preventDefault();
						void saveEdit();
					}}
				>
					<div class="flex items-center justify-between border-b border-border px-6 py-4">
						<h3 id="edit-note-title" class="text-lg font-semibold text-foreground">Edit Note</h3>
						<button
							type="button"
							aria-label={confirmDiscard ? 'Discard changes?' : 'Close'}
							onclick={requestCancelEdit}
							class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
						>
							<X size={20} />
						</button>
					</div>

					<div class="space-y-4 p-6">
						{#if editingNote && demoError}
							<div
								role="alert"
								class="flex items-center gap-3 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300"
							>
								<span class="min-w-0 flex-1">{demoError}</span>
								<button
									type="button"
									aria-label="Dismiss error"
									class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-red-300 hover:bg-red-500/20 hover:text-red-200"
									onclick={() => (demoError = null)}
								>
									<X size={14} />
								</button>
							</div>
						{/if}

						<div class="space-y-2">
							<label for="edit-title" class="text-sm font-medium text-muted-foreground">Title</label
							>
							<Input
								id="edit-title"
								bind:ref={editTitleInput}
								bind:value={editTitle}
								class="border-border bg-card focus-visible:ring-[3px] focus-visible:ring-ring/50"
							/>
						</div>

						<div class="space-y-2">
							<label for="edit-content" class="text-sm font-medium text-muted-foreground"
								>Content</label
							>
							<Textarea
								id="edit-content"
								bind:value={editContent}
								class="min-h-38 resize-none border-border bg-card focus-visible:ring-[3px] focus-visible:ring-ring/50"
							/>
						</div>
					</div>

					<div
						class="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background px-6 py-4"
					>
						<Button
							type="button"
							variant="ghost"
							onclick={requestCancelEdit}
							class="text-muted-foreground hover:text-foreground"
						>
							{confirmDiscard ? 'Discard changes?' : 'Cancel'}
						</Button>
						<Button
							type="submit"
							aria-busy={saving}
							disabled={saving}
							class="bg-sky-500 text-background hover:bg-sky-400"
						>
							<Save size={14} class="mr-2" />
							{saving ? 'Saving…' : 'Save Changes'}
						</Button>
					</div>
				</form>
			</div>
		</div>
	{/if}
</main>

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
