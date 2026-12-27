# svelte-idb docs site

The documentation website and live demo for svelte-idb. This is a private
SvelteKit app inside the bun-workspaces monorepo; the library itself lives at
the repository root (`src/lib`) and is published from there.

The demo and docs import the library from source via the `svelte-idb` alias
(see `svelte.config.js` and `vite.config.ts`), so no dist build is needed
while developing.

```bash
bun install        # from the repo root (installs all workspaces)
bun run dev        # from the repo root, or: cd apps/docs && bun run dev
bun run check      # type-check this app
bun run build      # production build
```
