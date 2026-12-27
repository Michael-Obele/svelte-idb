import adapter from '@sveltejs/adapter-auto';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		adapter: adapter(),
		alias: {
			// Demo consumes the library from monorepo-root source (no dist build needed).
			'svelte-idb': '../../src/lib',
			$ui: './src/routes/ui',
			'$ui/*': './src/routes/ui/*',
			$components: './src/routes/docs/_components',
			'$components/*': './src/routes/docs/_components/*'
		}
	}
};

export default config;
