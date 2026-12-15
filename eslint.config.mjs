import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

export default defineConfig([
	...nextVitals,
	...nextTs,
	{
		rules: {
			// eslint-plugin-react-hooks 7 makes this an error. useUsageLimit reads
			// localStorage in a mount effect so the static HTML and the first
			// client render match; moving it to useSyncExternalStore is a refactor
			// of its own. Kept visible as a warning until then.
			'react-hooks/set-state-in-effect': 'warn',
		},
	},
	globalIgnores(['.next/**', 'out/**', '.netlify/**', 'next-env.d.ts']),
])
