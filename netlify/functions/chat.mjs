/**
 * KAI chat function (Netlify Functions v2).
 *
 * POST { "message": string } -> { "response": string }
 *
 * This function spends the site's OpenAI key, so every request is checked
 * before OpenAI is called: method, origin, body size, input shape and length,
 * then a server-side daily rate limit. The key never leaves the server and
 * the caller cannot choose the model, the system prompt or the token budget.
 */

import { getStore } from '@netlify/blobs'
import OpenAI from 'openai'

import {
	corsHeaders,
	createDailyRateLimiter,
	createOriginPolicy,
	intFromEnv,
	json,
	readBodyCapped,
} from '../lib/guard.mjs'
import { KAI_SYSTEM_PROMPT } from '../lib/persona.mjs'

export const LIMITS = {
	maxBodyBytes: 4096,
	maxMessageChars: 1000,
	maxOutputTokens: 600,
	perIpPerDay: 12,
	globalPerDay: 300,
	openAiTimeoutMs: 20_000,
}

// gpt-3.5-turbo is listed as shut down on OpenAI's deprecations page
// (2026-10-23). The model is a server setting only; callers cannot pick it.
export const DEFAULT_MODEL = 'gpt-6-luna'
const MODEL_ID = /^[a-z0-9][a-z0-9.:_-]{0,63}$/i
const SITE_NAME = 'xy-kai'
const PRODUCTION_ORIGINS = ['https://xy-kai.netlify.app']

/**
 * Build the request handler. Everything with a side effect is injected so the
 * tests can run it without Netlify, a network or a real key.
 */
export function createChatHandler({
	env = process.env,
	getOpenAI = (apiKey) =>
		new OpenAI({ apiKey, timeout: LIMITS.openAiTimeoutMs, maxRetries: 0 }),
	getRateLimitStore = () => getStore({ name: 'chat-rate-limit', consistency: 'strong' }),
	now = () => new Date(),
	log = console,
} = {}) {
	const isAllowedOrigin = createOriginPolicy({
		siteName: SITE_NAME,
		productionOrigins: PRODUCTION_ORIGINS,
		env,
	})

	return async function handler(request, context) {
		const origin = request.headers.get('origin')
		const originAllowed = isAllowedOrigin(origin)
		const cors = originAllowed ? corsHeaders(origin) : {}

		if (request.method === 'OPTIONS') {
			return originAllowed
				? new Response(null, { status: 204, headers: cors })
				: json(403, { error: 'HTTP 403: origin not allowed' })
		}

		if (request.method !== 'POST') {
			return json(
				405,
				{ error: 'HTTP 405: method not allowed' },
				{ ...cors, Allow: 'POST, OPTIONS' }
			)
		}

		// Browsers send Origin on every cross-origin request and on same-origin
		// POSTs, so a missing or unknown Origin is not the site's own page.
		if (!originAllowed) {
			return json(403, { error: 'HTTP 403: origin not allowed' })
		}

		const contentType = request.headers.get('content-type') ?? ''
		if (!contentType.toLowerCase().startsWith('application/json')) {
			return json(415, { error: 'HTTP 415: send application/json' }, cors)
		}

		const raw = await readBodyCapped(request, LIMITS.maxBodyBytes)
		if (raw === null) {
			return json(413, { error: 'HTTP 413: request too large' }, cors)
		}

		let message
		try {
			message = JSON.parse(raw)?.message
		} catch {
			return json(400, { error: 'HTTP 400: body must be JSON' }, cors)
		}
		if (typeof message !== 'string' || message.trim().length === 0) {
			return json(400, { error: 'Message is required' }, cors)
		}
		message = message.trim()
		if (message.length > LIMITS.maxMessageChars) {
			return json(
				413,
				{
					error: `HTTP 413: message is longer than ${LIMITS.maxMessageChars} characters`,
				},
				cors
			)
		}

		const apiKey = env.OPENAI_API_KEY
		if (!apiKey) {
			log.error('KAI chat: OPENAI_API_KEY is not set')
			return json(500, { error: 'HTTP 500: chat is not configured' }, cors)
		}

		const ip = context?.ip
		if (!ip) {
			log.error('KAI chat: no client IP on the request')
			return json(503, { error: 'HTTP 503: chat is unavailable' }, cors)
		}

		// Rate limit before spending anything. A store failure blocks the call.
		let verdict
		try {
			const limiter = createDailyRateLimiter({
				store: getRateLimitStore(),
				perIpLimit: intFromEnv(env.CHAT_LIMIT_PER_IP_PER_DAY, LIMITS.perIpPerDay),
				globalLimit: intFromEnv(env.CHAT_LIMIT_GLOBAL_PER_DAY, LIMITS.globalPerDay),
				hashSecret: apiKey,
				now,
			})
			verdict = await limiter.hit(ip)
		} catch (error) {
			log.error('KAI chat: rate limit store failed', {
				name: error?.name,
				message: error?.message,
			})
			return json(503, { error: 'HTTP 503: chat is unavailable' }, cors)
		}
		if (!verdict.allowed) {
			log.warn('KAI chat: rate limit reached', { scope: verdict.scope })
			return json(
				429,
				{
					error:
						verdict.scope === 'ip'
							? 'Daily rate limit reached for this visitor. Come back tomorrow.'
							: 'Daily rate limit reached for the site. Come back tomorrow.',
				},
				{ ...cors, 'Retry-After': String(verdict.retryAfter) }
			)
		}

		const model = MODEL_ID.test(env.OPENAI_MODEL ?? '') ? env.OPENAI_MODEL : DEFAULT_MODEL

		try {
			const completion = await getOpenAI(apiKey).chat.completions.create({
				model,
				messages: [
					{ role: 'system', content: KAI_SYSTEM_PROMPT },
					{ role: 'user', content: message },
				],
				max_completion_tokens: LIMITS.maxOutputTokens,
				stream: false,
			})

			const response =
				completion.choices[0]?.message?.content ||
				'Sorry, I could not generate a response.'
			return json(200, { response }, cors)
		} catch (error) {
			// Log the upstream detail on the server; send the caller a fixed message.
			const status = Number.isInteger(error?.status) ? error.status : undefined
			log.error('KAI chat: OpenAI call failed', {
				status,
				name: error?.constructor?.name ?? error?.name,
				code: error?.code,
			})

			if (status === 429) {
				return json(429, { error: 'OpenAI API rate limit or quota exceeded' }, cors)
			}
			if (status === 401 || status === 403) {
				return json(502, { error: 'HTTP 502: OpenAI API rejected the request' }, cors)
			}
			// The SDK's error classes do not set `name` (it stays "Error"), so the
			// timeout has to be matched by class.
			if (
				error instanceof OpenAI.APIConnectionTimeoutError ||
				error?.name === 'APIConnectionTimeoutError'
			) {
				return json(504, { error: 'HTTP 504: OpenAI API timed out' }, cors)
			}
			return json(502, { error: 'HTTP 502: OpenAI API call failed' }, cors)
		}
	}
}

export default createChatHandler()
