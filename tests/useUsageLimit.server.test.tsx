// @vitest-environment node
import { renderToString } from 'react-dom/server'
import { expect, test } from 'vitest'

import { useUsageLimit } from '@/hooks/useUsageLimit'

function Remaining() {
	const { remainingQuestions } = useUsageLimit()
	return <span>{remainingQuestions}</span>
}

test('the static export renders the server snapshot: 10 questions left', () => {
	expect(renderToString(<Remaining />)).toBe('<span>10</span>')
})
