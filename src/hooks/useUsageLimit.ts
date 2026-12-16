'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { UsageLimit } from '@/types/chat'

const MAX_DAILY_QUESTIONS = 10
const STORAGE_KEYS = {
	usageCount: 'kai_usage_count',
	lastUsed: 'kai_last_used',
	oneMoreUsed: 'kai_one_more_used',
}

interface UsageSnapshot {
	usageLimit: UsageLimit
	oneMoreUsed: boolean
}

/** No usage yet. Also what the server (static export) renders. */
const EMPTY: UsageSnapshot = {
	usageLimit: { count: 0, lastUsed: '' },
	oneMoreUsed: false,
}

function isToday(iso: string | null): boolean {
	return !!iso && new Date(iso).toDateString() === new Date().toDateString()
}

/**
 * A stored count is used only if it is a non-negative integer. Anything else
 * (hand-edited, corrupted, "NaN") counts as 0. The server-side rate limit is
 * what bounds spend; this counter is a courtesy display that any visitor can
 * reset by clearing site data, so treating bad data as "limit reached" would
 * add no protection and could lock out an honest visitor for the day.
 */
function parseCount(raw: string): number {
	return /^\d+$/.test(raw) ? Number(raw) : 0
}

// --- storage: localStorage, or memory when the browser refuses it ---------

// When site data is blocked, touching localStorage throws (SecurityError), and
// a full quota makes setItem throw. Then the count lives in memory for this
// page load instead of crashing the render.
const memory = new Map<string, string>()
let memoryOnly = false

function switchToMemory() {
	if (memoryOnly) return
	memoryOnly = true
	for (const key of Object.values(STORAGE_KEYS)) {
		try {
			const value = localStorage.getItem(key)
			if (value !== null) memory.set(key, value)
		} catch {
			// Nothing readable to carry over.
		}
	}
}

function readItem(key: string): string | null {
	if (!memoryOnly) {
		try {
			return localStorage.getItem(key)
		} catch {
			switchToMemory()
		}
	}
	return memory.get(key) ?? null
}

function writeItem(key: string, value: string | null) {
	if (!memoryOnly) {
		try {
			if (value === null) localStorage.removeItem(key)
			else localStorage.setItem(key, value)
			return
		} catch {
			switchToMemory()
		}
	}
	if (value === null) memory.delete(key)
	else memory.set(key, value)
}

// --- the count as an external store ----------------------------------------

const listeners = new Set<() => void>()

function emitChange() {
	for (const listener of listeners) listener()
}

/** Milliseconds until just after the next local midnight. */
function msUntilTomorrow(): number {
	const next = new Date()
	next.setHours(24, 0, 1, 0)
	return next.getTime() - Date.now()
}

function subscribe(listener: () => void) {
	listeners.add(listener)
	// Another tab changed the count.
	window.addEventListener('storage', listener)
	// The day may have changed while the tab was hidden or the machine asleep.
	window.addEventListener('focus', listener)
	document.addEventListener('visibilitychange', listener)
	// A tab left open past midnight starts the new day without a reload.
	let timer: ReturnType<typeof setTimeout>
	const scheduleMidnight = () => {
		timer = setTimeout(() => {
			listener()
			scheduleMidnight()
		}, msUntilTomorrow())
	}
	scheduleMidnight()
	return () => {
		listeners.delete(listener)
		window.removeEventListener('storage', listener)
		window.removeEventListener('focus', listener)
		document.removeEventListener('visibilitychange', listener)
		clearTimeout(timer)
	}
}

// getSnapshot must return the same object until the data changes, so the
// snapshot is cached on the raw stored values plus today's date.
let cachedKey: string | null = null
let cachedSnapshot: UsageSnapshot = EMPTY

function getSnapshot(): UsageSnapshot {
	const count = readItem(STORAGE_KEYS.usageCount)
	const lastUsed = readItem(STORAGE_KEYS.lastUsed)
	const oneMore = readItem(STORAGE_KEYS.oneMoreUsed)
	const key = [count, lastUsed, oneMore, new Date().toDateString()].join('|')
	if (key === cachedKey) return cachedSnapshot

	cachedKey = key
	// A count from an earlier day does not apply today.
	cachedSnapshot =
		count && lastUsed && isToday(lastUsed)
			? {
					usageLimit: { count: parseCount(count), lastUsed },
					oneMoreUsed: isToday(oneMore),
				}
			: EMPTY
	return cachedSnapshot
}

function getServerSnapshot(): UsageSnapshot {
	return EMPTY
}

/** Write a fresh day to storage. */
function storeFreshDay() {
	writeItem(STORAGE_KEYS.usageCount, '0')
	writeItem(STORAGE_KEYS.lastUsed, new Date().toISOString())
	writeItem(STORAGE_KEYS.oneMoreUsed, null)
}

interface LimitState {
	remainingQuestions: number
	isLimitReached: boolean
	oneMoreUsed: boolean
}

function limitState({ usageLimit, oneMoreUsed }: UsageSnapshot): LimitState {
	const remainingQuestions = Math.max(
		0,
		MAX_DAILY_QUESTIONS - usageLimit.count + (oneMoreUsed ? 1 : 0)
	)
	return {
		remainingQuestions,
		// Reached only after the "one more" question has been asked as well.
		isLimitReached: oneMoreUsed && remainingQuestions === 0,
		oneMoreUsed,
	}
}

// --- hook ------------------------------------------------------------------

export function useUsageLimit() {
	const snapshot = useSyncExternalStore(
		subscribe,
		getSnapshot,
		getServerSnapshot
	)

	// Persist the daily reset when the stored count is from an earlier day.
	// This writes to the store only; the snapshot already reads as a new day.
	useEffect(() => {
		const count = readItem(STORAGE_KEYS.usageCount)
		const lastUsed = readItem(STORAGE_KEYS.lastUsed)
		if (count && lastUsed && !isToday(lastUsed)) {
			storeFreshDay()
			emitChange()
		}
	}, [])

	const incrementUsage = () => {
		const { usageLimit: current } = getSnapshot()
		writeItem(STORAGE_KEYS.usageCount, String(current.count + 1))
		writeItem(STORAGE_KEYS.lastUsed, new Date().toISOString())
		emitChange()
	}

	const resetUsage = () => {
		storeFreshDay()
		emitChange()
	}

	const giveOneMore = () => {
		if (!getSnapshot().oneMoreUsed) {
			writeItem(STORAGE_KEYS.oneMoreUsed, new Date().toISOString())
			emitChange()
		}
	}

	/** The limit as of right now, for a send that may come long after the last render. */
	const readLimitNow = () => limitState(getSnapshot())

	return {
		usageLimit: snapshot.usageLimit,
		incrementUsage,
		resetUsage,
		giveOneMore,
		readLimitNow,
		...limitState(snapshot),
	}
}
