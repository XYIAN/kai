import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'vitest'

const require = createRequire(import.meta.url)
const iconCss = readFileSync(require.resolve('primeicons/primeicons.css'), 'utf8')

function sourceFiles(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name)
		if (entry.isDirectory()) return sourceFiles(path)
		return /\.(ts|tsx)$/.test(entry.name) ? [path] : []
	})
}

test('every PrimeIcons icon used in src exists in the installed PrimeIcons', () => {
	const used = new Map()
	for (const file of sourceFiles('src')) {
		for (const [, name] of readFileSync(file, 'utf8').matchAll(/\bpi pi-([a-z0-9-]+)/g)) {
			used.set(name, file)
		}
	}
	// The scan itself must find the icons the page is known to use.
	assert.ok(used.has('send') && used.has('github'), 'icon scan found nothing')

	const missing = [...used].filter(([name]) => !iconCss.includes(`.pi-${name}:before`))
	assert.deepEqual(missing, [], `icons not in PrimeIcons: ${JSON.stringify(missing)}`)
})
