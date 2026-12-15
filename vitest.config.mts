import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

export default defineConfig({
	resolve: {
		alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
	},
	test: {
		// Function and guard tests run in Node. The hook test opts in to a DOM
		// with a `@vitest-environment happy-dom` comment at the top of the file.
		environment: 'node',
		include: ['tests/**/*.test.{mjs,ts,tsx}'],
	},
})
