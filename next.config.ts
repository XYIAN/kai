import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'

const nextConfig: NextConfig = {
	// Enable static export for Netlify deployment. `next dev` does not need it,
	// and rewrites (below) are not allowed together with it.
	output: isDev ? undefined : 'export',
	trailingSlash: true,
	images: {
		unoptimized: true,
	},
	// Development only. netlify.toml sends every path without a matching file
	// to /index.html. The static export has that file; `next dev` does not, so
	// under `netlify dev` the page would be a 404 without this.
	...(isDev && {
		async rewrites() {
			return [{ source: '/index.html', destination: '/' }]
		},
	}),
}

export default nextConfig
