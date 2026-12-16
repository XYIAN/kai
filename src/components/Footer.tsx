'use client'

import { Button } from 'primereact/button'

export function Footer() {
	const handleGitHubClick = () => {
		window.open('https://github.com/XYIAN', '_blank')
	}

	return (
		<footer className="fixed left-1/2 transform -translate-x-1/2 z-40">
			<Button
				icon="pi pi-github"
				label="Follow me on GitHub"
				className="p-button-text p-button-sm text-white"
				onClick={handleGitHubClick}
			/>
		</footer>
	)
}
