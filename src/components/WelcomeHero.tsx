'use client'

import { Fieldset } from 'primereact/fieldset'
import { Avatar } from 'primereact/avatar'

/**
 * Welcome Hero component with fancy UI
 *
 * @description
 * A sophisticated welcome section that introduces KAI with modern design elements,
 * animations, and clear call-to-action for users.
 *
 * @component
 * @example
 * ```tsx
 * <WelcomeHero />
 * ```
 *
 * @returns {JSX.Element} Rendered welcome hero component
 */
export function WelcomeHero() {
	return (
		<div className="text-center py-2 sm:py-3">
			{/* Animated KAI Logo */}
			<div className="relative mb-2 sm:mb-3">
				<div className="mb-2 kai-float">
					<div className="relative w-12 mx-auto">
						<div className="absolute bg-gradient-to-r rounded-full opacity-30"></div>
						<div className="relative z-10 w-full h-full flex items-center justify-center">
							<Avatar
								image="/kai-logo-4.webp"
								size="large"
								className="object-contain"
							/>
						</div>
					</div>
				</div>
				{/* Floating particles */}
				<div className="absolute top-0 left-1/4 w-2 bg-teal-400 rounded-full opacity-60"></div>
				<div
					className="absolute right-1/4 w-1 bg-blue-400 rounded-full opacity-60"
					style={{ animationDelay: '0.5s' }}
				></div>
				<div
					className="absolute bottom-0 left-1/3 bg-purple-400 rounded-full opacity-60"
					style={{ animationDelay: '1s' }}
				></div>
			</div>

			{/* Main Title */}
			<h1 className="text-xl sm:text-2xl md:text-3xl font-bold mb-2 kai-gradient-text">
				Welcome to KAI
			</h1>

			{/* Subtitle */}
			<p className="text-sm sm:text-base md:text-lg mb-3 font-light">
				Your AI-powered frontend development assistant
			</p>

			{/* Call to Action */}
			<Fieldset legend="Ready to get started?" className="mt-2">
				<p className="text-xs sm:text-sm">
					Type your question below and let&apos;s build something amazing
					together!
				</p>
			</Fieldset>
		</div>
	)
}
