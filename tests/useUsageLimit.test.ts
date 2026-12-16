// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useUsageLimit } from '@/hooks/useUsageLimit'

const KEYS = {
	count: 'kai_usage_count',
	lastUsed: 'kai_last_used',
	oneMore: 'kai_one_more_used',
}

// Midday, so the local calendar day is the same in every time zone.
const YESTERDAY = new Date('2026-12-14T12:00:00Z')
const TODAY = new Date('2026-12-15T12:00:00Z')

beforeEach(() => {
	localStorage.clear()
	vi.useFakeTimers({ toFake: ['Date'] })
	vi.setSystemTime(TODAY)
})

afterEach(() => {
	cleanup()
	vi.useRealTimers()
})

function store(count: number, lastUsed: Date, oneMore?: Date) {
	localStorage.setItem(KEYS.count, String(count))
	localStorage.setItem(KEYS.lastUsed, lastUsed.toISOString())
	if (oneMore) localStorage.setItem(KEYS.oneMore, oneMore.toISOString())
}

test('a first visit starts with 10 questions and writes nothing', () => {
	const { result } = renderHook(() => useUsageLimit())

	expect(result.current.usageLimit.count).toBe(0)
	expect(result.current.remainingQuestions).toBe(10)
	expect(result.current.oneMoreUsed).toBe(false)
	expect(result.current.isLimitReached).toBe(false)
	expect(localStorage.length).toBe(0)
})

test('incrementUsage counts a question and stores the count and the time', () => {
	const { result } = renderHook(() => useUsageLimit())

	act(() => result.current.incrementUsage())
	act(() => result.current.incrementUsage())

	expect(result.current.usageLimit.count).toBe(2)
	expect(result.current.remainingQuestions).toBe(8)
	expect(localStorage.getItem(KEYS.count)).toBe('2')
	expect(localStorage.getItem(KEYS.lastUsed)).toBe(TODAY.toISOString())
})

test("today's stored count is restored on mount", () => {
	store(7, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	expect(result.current.usageLimit.count).toBe(7)
	expect(result.current.remainingQuestions).toBe(3)
	expect(result.current.isLimitReached).toBe(false)
})

test('daily reset: a count from yesterday is cleared on mount', () => {
	store(10, YESTERDAY, YESTERDAY)
	const { result } = renderHook(() => useUsageLimit())

	expect(result.current.usageLimit.count).toBe(0)
	expect(result.current.remainingQuestions).toBe(10)
	expect(result.current.oneMoreUsed).toBe(false)
	expect(result.current.isLimitReached).toBe(false)
	expect(localStorage.getItem(KEYS.count)).toBe('0')
	expect(localStorage.getItem(KEYS.lastUsed)).toBe(TODAY.toISOString())
	expect(localStorage.getItem(KEYS.oneMore)).toBeNull()
})

test('daily reset: the count starts again the next day in the same tab', () => {
	vi.setSystemTime(YESTERDAY)
	const first = renderHook(() => useUsageLimit())
	for (let i = 0; i < 10; i++) act(() => first.result.current.incrementUsage())
	expect(first.result.current.remainingQuestions).toBe(0)
	first.unmount()

	vi.setSystemTime(TODAY)
	const second = renderHook(() => useUsageLimit())
	expect(second.result.current.usageLimit.count).toBe(0)
	expect(second.result.current.remainingQuestions).toBe(10)
})

test('at 10 questions nothing is left, and "one more" has not been used yet', () => {
	store(10, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	expect(result.current.remainingQuestions).toBe(0)
	expect(result.current.oneMoreUsed).toBe(false)
	// Chat.tsx opens the "one more" dialog in this state.
	expect(result.current.isLimitReached).toBe(false)
})

test('"one more" grants exactly one extra question', () => {
	store(10, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	act(() => result.current.giveOneMore())
	expect(result.current.oneMoreUsed).toBe(true)
	expect(result.current.remainingQuestions).toBe(1)
	expect(result.current.isLimitReached).toBe(false)
	expect(localStorage.getItem(KEYS.oneMore)).toBe(TODAY.toISOString())

	act(() => result.current.incrementUsage())
	expect(result.current.usageLimit.count).toBe(11)
	expect(result.current.remainingQuestions).toBe(0)
	expect(result.current.isLimitReached).toBe(true)
})

test('"one more" can be granted only once a day', () => {
	store(10, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	act(() => result.current.giveOneMore())
	vi.setSystemTime(new Date('2026-12-15T13:00:00Z'))
	act(() => result.current.giveOneMore())

	expect(result.current.remainingQuestions).toBe(1)
	expect(localStorage.getItem(KEYS.oneMore)).toBe(TODAY.toISOString())
})

test('a "one more" used today is restored on mount and stays spent', () => {
	store(11, TODAY, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	expect(result.current.oneMoreUsed).toBe(true)
	expect(result.current.remainingQuestions).toBe(0)
	expect(result.current.isLimitReached).toBe(true)
})

test('resetUsage clears the count and the "one more" grant', () => {
	store(11, TODAY, TODAY)
	const { result } = renderHook(() => useUsageLimit())

	act(() => result.current.resetUsage())

	expect(result.current.usageLimit.count).toBe(0)
	expect(result.current.remainingQuestions).toBe(10)
	expect(result.current.oneMoreUsed).toBe(false)
	expect(localStorage.getItem(KEYS.count)).toBe('0')
	expect(localStorage.getItem(KEYS.oneMore)).toBeNull()
})

test('two components using the hook share one count', () => {
	const a = renderHook(() => useUsageLimit())
	const b = renderHook(() => useUsageLimit())

	act(() => a.result.current.incrementUsage())

	expect(b.result.current.usageLimit.count).toBe(1)
	expect(b.result.current.remainingQuestions).toBe(9)
})

test('a change from another tab (storage event) is picked up', () => {
	const { result } = renderHook(() => useUsageLimit())

	act(() => {
		store(4, TODAY)
		window.dispatchEvent(new Event('storage'))
	})

	expect(result.current.usageLimit.count).toBe(4)
	expect(result.current.remainingQuestions).toBe(6)
})

test.each(['NaN', 'abc', '-3', '7.5', '1e3', ''])(
	'a stored count that is not a non-negative integer (%j) counts as 0',
	(raw) => {
		localStorage.setItem(KEYS.count, raw)
		localStorage.setItem(KEYS.lastUsed, TODAY.toISOString())
		const { result } = renderHook(() => useUsageLimit())

		expect(result.current.usageLimit.count).toBe(0)
		expect(result.current.remainingQuestions).toBe(10)
		expect(result.current.isLimitReached).toBe(false)

		act(() => result.current.incrementUsage())
		expect(localStorage.getItem(KEYS.count)).toBe('1')
	}
)

test('a tab left open past midnight starts the new day without a reload', () => {
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
	const lateEvening = new Date(2026, 11, 15, 23, 0) // local time
	vi.setSystemTime(lateEvening)
	store(11, lateEvening, lateEvening)
	const { result } = renderHook(() => useUsageLimit())
	expect(result.current.isLimitReached).toBe(true)

	act(() => vi.advanceTimersByTime(9 * 60 * 60 * 1000)) // 08:00 next day

	expect(result.current.isLimitReached).toBe(false)
	expect(result.current.remainingQuestions).toBe(10)
	expect(result.current.readLimitNow().remainingQuestions).toBe(10)
})

test('readLimitNow reflects a new day even before anything re-renders', () => {
	const lateEvening = new Date(2026, 11, 15, 23, 0)
	vi.setSystemTime(lateEvening)
	store(10, lateEvening)
	const { result } = renderHook(() => useUsageLimit())
	expect(result.current.readLimitNow().remainingQuestions).toBe(0)

	vi.setSystemTime(new Date(2026, 11, 16, 8, 0)) // no timer has fired
	expect(result.current.readLimitNow()).toEqual({
		remainingQuestions: 10,
		isLimitReached: false,
		oneMoreUsed: false,
	})
})
