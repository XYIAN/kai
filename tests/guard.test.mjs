import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
	createDailyRateLimiter,
	createOriginPolicy,
	rateLimitSubject,
	readBodyCapped,
} from '../netlify/lib/guard.mjs'
import { createMemoryStore } from './helpers.mjs'

const policy = (env = {}) =>
	createOriginPolicy({ siteName: 'xy-kai', productionOrigins: ['https://xy-kai.netlify.app'], env })

test('origin policy allows production and this site\'s deploy previews only', () => {
	const allowed = policy()
	assert.equal(allowed('https://xy-kai.netlify.app'), true)
	assert.equal(allowed('https://deploy-preview-12--xy-kai.netlify.app'), true)
	assert.equal(allowed('https://deploy-preview-1--xy-kai.netlify.app'), true)

	for (const origin of [
		null,
		'',
		'null',
		'https://example.org',
		'http://xy-kai.netlify.app',
		'https://xy-kai.netlify.app.evil.example',
		'https://evil--xy-kai.netlify.app.evil.example',
		'https://a--xy-kai-netlify.app',
		'https://x--other-site.netlify.app',
		'https://evil.example/--xy-kai.netlify.app',
		'http://localhost:8888',
		'https://evil--xy-kai.netlify.app',
		'https://some-branch--xy-kai.netlify.app',
		'https://deploy-preview-12-evil--xy-kai.netlify.app',
		'https://deploy-preview---xy-kai.netlify.app',
		'https://DEPLOY-PREVIEW-12--xy-kai.netlify.app',
		'https://xy-kai.netlify.app/',
		'https://xy-kai.netlify.app:443',
	]) {
		assert.equal(allowed(origin), false, String(origin))
	}
})

test('origin policy allows localhost only under netlify dev', () => {
	const dev = policy({ NETLIFY_DEV: 'true' })
	assert.equal(dev('http://localhost:8888'), true)
	assert.equal(dev('http://127.0.0.1:3000'), true)
	assert.equal(dev('http://localhost.evil.example'), false)
	assert.equal(dev('https://example.org'), false)
})

test('origin policy accepts extra origins from ALLOWED_ORIGINS', () => {
	const allowed = policy({ ALLOWED_ORIGINS: 'https://kai.example.com, https://two.example.com' })
	assert.equal(allowed('https://kai.example.com'), true)
	assert.equal(allowed('https://two.example.com'), true)
	assert.equal(allowed('https://three.example.com'), false)
})

test('readBodyCapped refuses a body over the cap, declared or not', async () => {
	const big = 'x'.repeat(5000)
	const declared = new Request('https://x.test', { method: 'POST', body: big })
	assert.equal(await readBodyCapped(declared, 4096), null)

	const stream = new ReadableStream({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(big))
			controller.close()
		},
	})
	const undeclared = new Request('https://x.test', { method: 'POST', body: stream, duplex: 'half' })
	assert.equal(undeclared.headers.get('content-length'), null)
	assert.equal(await readBodyCapped(undeclared, 4096), null)

	const small = new Request('https://x.test', { method: 'POST', body: '{"a":1}' })
	assert.equal(await readBodyCapped(small, 4096), '{"a":1}')
})

function limiter(overrides = {}) {
	const store = overrides.store ?? createMemoryStore()
	const clock = { now: new Date('2026-12-15T10:00:00Z') }
	const instance = createDailyRateLimiter({
		store,
		perIpLimit: 3,
		globalLimit: 5,
		hashSecret: 'test-secret',
		backoff: async () => {},
		now: () => clock.now,
		...overrides,
	})
	return { instance, store, clock }
}

test('rate limiter blocks an IP after its daily cap and resets the next UTC day', async () => {
	const { instance, clock } = limiter()
	for (let i = 0; i < 3; i++) assert.equal((await instance.hit('203.0.113.7')).allowed, true)

	const blocked = await instance.hit('203.0.113.7')
	assert.deepEqual({ allowed: blocked.allowed, scope: blocked.scope }, { allowed: false, scope: 'ip' })
	assert.equal(blocked.retryAfter, 14 * 3600)

	assert.equal((await instance.hit('203.0.113.8')).allowed, true)

	clock.now = new Date('2026-12-16T00:00:01Z')
	assert.equal((await instance.hit('203.0.113.7')).allowed, true)
})

test('rate limiter enforces the site-wide cap across IPs and stops writing', async () => {
	const { instance, store } = limiter()
	for (let i = 0; i < 5; i++) assert.equal((await instance.hit(`198.51.100.${i}`)).allowed, true)

	const writesAtCap = store.writes
	for (let i = 5; i < 25; i++) {
		const verdict = await instance.hit(`198.51.100.${i}`)
		assert.deepEqual({ allowed: verdict.allowed, scope: verdict.scope }, { allowed: false, scope: 'global' })
	}
	assert.equal(store.writes, writesAtCap)
})

test('rate limiter does not store raw IP addresses', async () => {
	const { instance, store } = limiter()
	await instance.hit('203.0.113.7')
	for (const key of store.entries.keys()) assert.equal(key.includes('203.0.113.7'), false, key)
})

test('rate limiter allows exactly the cap under concurrent requests', async () => {
	const { instance } = limiter({ perIpLimit: 100, globalLimit: 4 })
	const verdicts = await Promise.all(Array.from({ length: 6 }, (_, i) => instance.hit(`192.0.2.${i}`)))
	assert.equal(verdicts.filter((v) => v.allowed).length, 4)
	assert.equal(verdicts.filter((v) => v.scope === 'global').length, 2)
})

test('rate limiter treats one IPv6 /64 as one visitor', async () => {
	assert.equal(rateLimitSubject('203.0.113.7'), '203.0.113.7')
	assert.equal(rateLimitSubject('::ffff:203.0.113.7'), '203.0.113.7')
	assert.equal(rateLimitSubject('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64')
	assert.equal(rateLimitSubject('2001:0DB8:0001:0002::1'), '2001:db8:1:2::/64')
	assert.equal(rateLimitSubject('2001:db8::1'), '2001:db8:0:0::/64')
	assert.equal(rateLimitSubject('::1'), '0:0:0:0::/64')
	assert.notEqual(rateLimitSubject('2001:db8:1:3::1'), rateLimitSubject('2001:db8:1:2::1'))

	const { instance } = limiter()
	for (let i = 0; i < 3; i++) {
		assert.equal((await instance.hit(`2001:db8:1:2::${i + 1}`)).allowed, true)
	}
	assert.equal((await instance.hit('2001:db8:1:2:ffff::9')).scope, 'ip')
	assert.equal((await instance.hit('2001:db8:1:3::1')).allowed, true)
})

test('rate limiter deletes counters from earlier days on the first hit of a day', async () => {
	const { instance, store, clock } = limiter()
	await instance.hit('203.0.113.7')
	await instance.hit('203.0.113.8')
	assert.equal(store.entries.size, 3)

	clock.now = new Date('2026-12-16T00:00:01Z')
	await instance.hit('203.0.113.7')
	assert.deepEqual(
		[...store.entries.keys()].every((key) => key.startsWith('2026-12-16/')),
		true
	)
	assert.equal(store.entries.size, 2)
})

test('rate limiter refuses a corrupt counter instead of resetting it', async () => {
	const { instance, store } = limiter()
	await instance.hit('203.0.113.7')
	store.entries.set('2026-12-15/global', { data: { count: 'x' }, etag: '"bad"' })
	await assert.rejects(instance.hit('203.0.113.7'), /corrupt/)
})

test('rate limiter throws when the store fails', async () => {
	const store = {
		async getWithMetadata() {
			throw new Error('store down')
		},
	}
	await assert.rejects(limiter({ store }).instance.hit('203.0.113.7'), /store down/)
})
