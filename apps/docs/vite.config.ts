import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const rootLib = path.resolve(import.meta.dirname, '../../src/lib');

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// Docs demo consumes the library from monorepo-root source (no dist build needed).
	resolve: {
		alias: [
			{
				find: /^svelte-idb\/svelte(\/index(?:\.js)?)?$/,
				replacement: path.join(rootLib, 'svelte/index.ts')
			},
			{ find: /^svelte-idb(\/index(?:\.js)?)?$/, replacement: path.join(rootLib, 'index.ts') }
		]
	},
	server: {
		fs: { allow: [path.resolve(import.meta.dirname, '../..')] }
	}
});
