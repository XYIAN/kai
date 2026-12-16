// @vitest-environment happy-dom
// Its own file: the hook switches to in-memory storage for the rest of the
// page load once localStorage throws, and that state is per module.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useUsageLimit } from '@/hooks/useUsageLimit'

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] })
	vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
	// Site data blocked: every storage call throws, as browsers do.
	for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
		vi.spyOn(Storage.prototype, method).mockImplementation(() => {
			throw new DOMException('The operation is insecure.', 'SecurityError')
		})
	}
})

afterEach(() => {
	cleanup()
	vi.restoreAllMocks()
	vi.useRealTimers()
})

test('blocked storage does not crash the render, and the count works in memory', () => {
	const { result } = renderHook(() => useUsageLimit())
	expect(result.current.remainingQuestions).toBe(10)

	act(() => result.current.incrementUsage())
	act(() => result.current.incrementUsage())
	expect(result.current.usageLimit.count).toBe(2)
	expect(result.current.remainingQuestions).toBe(8)

	act(() => result.current.resetUsage())
	expect(result.current.remainingQuestions).toBe(10)
})

test('the "one more" grant also works in memory', () => {
	const { result } = renderHook(() => useUsageLimit())
	for (let i = 0; i < 10; i++) act(() => result.current.incrementUsage())
	expect(result.current.remainingQuestions).toBe(0)

	act(() => result.current.giveOneMore())
	expect(result.current.oneMoreUsed).toBe(true)
	expect(result.current.remainingQuestions).toBe(1)
})
