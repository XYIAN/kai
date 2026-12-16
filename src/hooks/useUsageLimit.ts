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

// --- localStorage as an external store -------------------------------------

const listeners = new Set<() => void>()

function emitChange() {
	for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
	listeners.add(listener)
	// Another tab changed the count.
	window.addEventListener('storage', listener)
	return () => {
		listeners.delete(listener)
		window.removeEventListener('storage', listener)
	}
}

// getSnapshot must return the same object until the data changes, so the
// snapshot is cached on the raw stored values plus today's date.
let cachedKey: string | null = null
let cachedSnapshot: UsageSnapshot = EMPTY

function getSnapshot(): UsageSnapshot {
	const count = localStorage.getItem(STORAGE_KEYS.usageCount)
	const lastUsed = localStorage.getItem(STORAGE_KEYS.lastUsed)
	const oneMore = localStorage.getItem(STORAGE_KEYS.oneMoreUsed)
	const key = [count, lastUsed, oneMore, new Date().toDateString()].join('|')
	if (key === cachedKey) return cachedSnapshot

	cachedKey = key
	// A count from an earlier day does not apply today.
	cachedSnapshot =
		count && lastUsed && isToday(lastUsed)
			? {
					usageLimit: { count: parseInt(count, 10), lastUsed },
					oneMoreUsed: isToday(oneMore),
				}
			: EMPTY
	return cachedSnapshot
}

function getServerSnapshot(): UsageSnapshot {
	return EMPTY
}

/** Write a fresh day to localStorage. */
function storeFreshDay() {
	localStorage.setItem(STORAGE_KEYS.usageCount, '0')
	localStorage.setItem(STORAGE_KEYS.lastUsed, new Date().toISOString())
	localStorage.removeItem(STORAGE_KEYS.oneMoreUsed)
}

// --- hook ------------------------------------------------------------------

export function useUsageLimit() {
	const { usageLimit, oneMoreUsed } = useSyncExternalStore(
		subscribe,
		getSnapshot,
		getServerSnapshot
	)

	// Persist the daily reset when the stored count is from an earlier day.
	// This writes to the store only; the snapshot already reads as a new day.
	useEffect(() => {
		const count = localStorage.getItem(STORAGE_KEYS.usageCount)
		const lastUsed = localStorage.getItem(STORAGE_KEYS.lastUsed)
		if (count && lastUsed && !isToday(lastUsed)) {
			storeFreshDay()
			emitChange()
		}
	}, [])

	const incrementUsage = () => {
		const { usageLimit: current } = getSnapshot()
		localStorage.setItem(STORAGE_KEYS.usageCount, String(current.count + 1))
		localStorage.setItem(STORAGE_KEYS.lastUsed, new Date().toISOString())
		emitChange()
	}

	const resetUsage = () => {
		storeFreshDay()
		emitChange()
	}

	const giveOneMore = () => {
		if (!getSnapshot().oneMoreUsed) {
			localStorage.setItem(STORAGE_KEYS.oneMoreUsed, new Date().toISOString())
			emitChange()
		}
	}

	const remainingQuestions = Math.max(
		0,
		MAX_DAILY_QUESTIONS - usageLimit.count + (oneMoreUsed ? 1 : 0)
	)
	// Reached only after the "one more" question has been asked as well.
	const isLimitReached = oneMoreUsed && remainingQuestions === 0

	return {
		usageLimit,
		incrementUsage,
		resetUsage,
		giveOneMore,
		isLimitReached,
		oneMoreUsed,
		remainingQuestions,
	}
}
