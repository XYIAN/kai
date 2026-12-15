/**
 * API utility for the KAI chatbot.
 *
 * The site is a static export, so the only chat backend is the Netlify
 * Function in `netlify/functions/chat.mjs`. Run `netlify dev` locally: plain
 * `next dev` serves the pages but has no chat endpoint.
 */

const CHAT_ENDPOINT = '/.netlify/functions/chat'

/**
 * Send a chat message to the chat function
 * @param message - The message to send
 * @returns Promise with the API response
 */
export async function sendChatMessage(message: string): Promise<Response> {
	return fetch(CHAT_ENDPOINT, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({ message }),
	})
}
