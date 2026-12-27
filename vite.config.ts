import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Root is the library package only (docs site lives in apps/docs).
// This config exists so Vitest browser tests can compile .svelte.ts runes modules.
export default defineConfig({ plugins: [svelte()] });
