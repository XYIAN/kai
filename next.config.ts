import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
	// Static export for Netlify. Unknown paths get out/404.html.
	output: 'export',
	trailingSlash: true,
	images: {
		unoptimized: true,
	},
}

export default nextConfig
