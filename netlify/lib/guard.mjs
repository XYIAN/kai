/**
 * Request guards shared by the Netlify functions that spend the OpenAI key.
 *
 * This file lives outside `netlify/functions` on purpose, so Netlify does not
 * try to deploy it as a function of its own.
 *
 * What these guards do and do not do:
 * - The origin allow-list stops other websites from calling the function from
 *   a visitor's browser. It does not stop curl, which can send any Origin.
 * - The server-side rate limit is what bounds spend: a per-IP daily cap and a
 *   site-wide daily cap, both counted before OpenAI is called.
 */

import { createHmac } from 'node:crypto'

const JSON_HEADERS = {
	'Content-Type': 'application/json; charset=utf-8',
	'Cache-Control': 'no-store',
	'X-Content-Type-Options': 'nosniff',
}

/**
 * Build the origin check for one site.
 *
 * Allowed: the production origin, this site's own Netlify deploy previews and
 * branch deploys (`https://<anything>--<site>.netlify.app`), any extra origins
 * listed in `ALLOWED_ORIGINS` (comma separated), and localhost only while
 * running under `netlify dev`.
 */
export function createOriginPolicy({ siteName, productionOrigins, env = process.env }) {
	const exact = new Set(productionOrigins)
	for (const extra of (env.ALLOWED_ORIGINS ?? '').split(',')) {
		const origin = extra.trim()
		if (origin) exact.add(origin)
	}
	const preview = new RegExp(`^https://[a-z0-9-]+--${escapeRegExp(siteName)}\\.netlify\\.app$`)
	const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/
	const isDev = env.NETLIFY_DEV === 'true'

	return function isAllowedOrigin(origin) {
		if (typeof origin !== 'string' || origin.length === 0 || origin.length > 200) return false
		if (exact.has(origin)) return true
		if (preview.test(origin)) return true
		return isDev && local.test(origin)
	}
}

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** CORS headers for an origin that has already passed the allow-list. */
export function corsHeaders(origin) {
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Methods': 'POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type',
		'Access-Control-Max-Age': '600',
		Vary: 'Origin',
	}
}

export function json(status, body, extraHeaders = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { ...JSON_HEADERS, Vary: 'Origin', ...extraHeaders },
	})
}

/**
 * Read the request body as text, refusing anything over `maxBytes`.
 * Returns `null` when the body is too large.
 */
export async function readBodyCapped(request, maxBytes) {
	const declared = Number(request.headers.get('content-length'))
	if (Number.isFinite(declared) && declared > maxBytes) return null
	if (!request.body) return ''

	const reader = request.body.getReader()
	const chunks = []
	let received = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		received += value.byteLength
		if (received > maxBytes) {
			await reader.cancel().catch(() => {})
			return null
		}
		chunks.push(value)
	}
	return new TextDecoder().decode(Buffer.concat(chunks))
}

export function utcDay(now = new Date()) {
	return now.toISOString().slice(0, 10)
}

function secondsUntilNextUtcDay(now) {
	const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
	return Math.max(1, Math.ceil((next - now.getTime()) / 1000))
}

/** Read a positive integer setting, falling back when unset or invalid. */
export function intFromEnv(value, fallback) {
	const parsed = Number.parseInt(value ?? '', 10)
	return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * Daily rate limiter backed by a key-value store with the Netlify Blobs API
 * (`getWithMetadata`, `setJSON` with `onlyIfNew` / `onlyIfMatch`).
 *
 * `hit(ip)` counts one request. It checks the site-wide cap first, then the
 * per-IP cap, and writes nothing once a cap is reached, so a flood cannot grow
 * the store past the site-wide cap per day. Client IPs are stored only as a
 * keyed hash.
 *
 * Any store failure throws: callers must treat that as "do not call OpenAI".
 */
export function createDailyRateLimiter({ store, perIpLimit, globalLimit, hashSecret, now = () => new Date() }) {
	async function read(key) {
		const entry = await store.getWithMetadata(key, { type: 'json' })
		if (!entry) return { count: 0, etag: undefined }
		const count = Number.isInteger(entry.data?.count) ? entry.data.count : 0
		return { count, etag: entry.etag }
	}

	// Compare-and-set increment. Returns the new count, or `null` when the
	// limit is already reached. Retries when another request wrote in between.
	async function increment(key, limit) {
		for (let attempt = 0; attempt < 5; attempt++) {
			const { count, etag } = await read(key)
			if (count >= limit) return null
			const condition = etag ? { onlyIfMatch: etag } : { onlyIfNew: true }
			const result = await store.setJSON(key, { count: count + 1 }, condition)
			if (result?.modified !== false) return count + 1
		}
		throw new Error('rate limit counter is contended')
	}

	return {
		async hit(ip) {
			const at = now()
			const day = utcDay(at)
			const retryAfter = secondsUntilNextUtcDay(at)
			const ipHash = createHmac('sha256', hashSecret).update(`${day}:${ip}`).digest('hex').slice(0, 32)
			const ipKey = `${day}/ip/${ipHash}`
			const globalKey = `${day}/global`

			if ((await read(globalKey)).count >= globalLimit) {
				return { allowed: false, scope: 'global', retryAfter }
			}
			if ((await increment(ipKey, perIpLimit)) === null) {
				return { allowed: false, scope: 'ip', retryAfter }
			}
			if ((await increment(globalKey, globalLimit)) === null) {
				return { allowed: false, scope: 'global', retryAfter }
			}
			return { allowed: true, retryAfter }
		},
	}
}
