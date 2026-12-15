/** In-memory stand-in for a Netlify Blobs store, with ETag compare-and-set. */
export function createMemoryStore() {
	const entries = new Map()
	let version = 0
	return {
		entries,
		writes: 0,
		async getWithMetadata(key) {
			const entry = entries.get(key)
			return entry ? { data: structuredClone(entry.data), etag: entry.etag, metadata: {} } : null
		},
		async list() {
			return { blobs: [...entries.keys()].map((key) => ({ key })), directories: [] }
		},
		async delete(key) {
			entries.delete(key)
		},
		async setJSON(key, data, { onlyIfNew, onlyIfMatch } = {}) {
			const current = entries.get(key)
			if (onlyIfNew && current) return { modified: false }
			if (onlyIfMatch && (!current || current.etag !== onlyIfMatch)) return { modified: false }
			const etag = `"v${++version}"`
			entries.set(key, { data: structuredClone(data), etag })
			this.writes++
			return { modified: true, etag }
		},
	}
}

/** Fake OpenAI client that records every call and never touches the network. */
export function createFakeOpenAI({ reply = 'Hello from KAI', error } = {}) {
	const calls = []
	const client = {
		chat: {
			completions: {
				async create(params) {
					calls.push(params)
					if (error) throw error
					return { choices: [{ message: { content: reply } }] }
				},
			},
		},
	}
	return { calls, getOpenAI: () => client }
}

export const silentLog = { error() {}, warn() {}, log() {} }
