# KAI - Kyle's AI Assistant

[![CI](https://github.com/XYIAN/kai/actions/workflows/ci.yml/badge.svg)](https://github.com/XYIAN/kai/actions/workflows/ci.yml)

**Live: [xy-kai.netlify.app](https://xy-kai.netlify.app)**

![KAI's start screen: a welcome card, the "Ask Kyle anything..." input and the questions-left counter](docs/screenshot.webp)

KAI is a chatbot for Kyle Dilbeck's portfolio. Visitors ask about Kyle's background, skills and work, and KAI answers in a persona backed by the OpenAI API. The site is a static Next.js page; one Netlify Function holds the OpenAI key and does the talking.

## Features

- **AI chatbot** with KAI's persona (Kyle's AI assistant)
- **PrimeReact UI** with a dark glass theme, responsive from phone to desktop
- **Daily question counter** in the browser (10 a day, plus "one more")
- **Server-side protection** for the OpenAI key: origin allow-list, daily rate limits, input and output caps
- **Sound hooks** for send, response and error (the files in `public/sounds/` are placeholders, so nothing plays yet)
- **Portfolio links** to Kyle's website, LinkedIn and GitHub

## Architecture

```
Browser ── static page (Next.js export on the Netlify CDN)
   │
   └─ POST /.netlify/functions/chat  { "message": "..." }
          │  1. method and origin allow-list
          │  2. JSON only, 4 KB body, 1000-character message
          │  3. daily rate limit in Netlify Blobs (per visitor, then site-wide)
          └─ OpenAI Chat Completions ──> { "response": "..." }
```

- **Static export.** `next build` writes plain files to `out/` (`output: 'export'`). There is no Next.js server in production and no Next API route.
- **Netlify Function v2** (`netlify/functions/chat.mjs`). The only backend. It reads `OPENAI_API_KEY` on the server; the browser never sees it. The caller cannot choose the model, the system prompt or the token budget.
- **Origin allow-list** (`netlify/lib/guard.mjs`). The function answers only the production origin, this site's deploy previews (`deploy-preview-<n>--xy-kai.netlify.app`), origins listed in `ALLOWED_ORIGINS`, and localhost under `netlify dev`. It never sends `Access-Control-Allow-Origin: *`. This stops other websites from using the function from a visitor's browser. It does not stop a script that fakes the `Origin` header; the rate limit covers that.
- **Rate limit in Netlify Blobs.** Counted before OpenAI is called: 12 requests per visitor and 300 for the whole site per UTC day (an IPv6 /64 counts as one visitor; IPs are stored only as a keyed hash). Over the limit returns 429 with `Retry-After`. If the counter store is unavailable the function returns 503 and does not call OpenAI.
- **Caps.** 600 output tokens, 20 second timeout, no retries. Errors return fixed messages; upstream detail is logged on the server only.
- **Persona.** The system prompt lives in one place, `netlify/lib/persona.mjs`.
- **Browser counter.** `src/hooks/useUsageLimit.ts` keeps the "questions left today" count in localStorage. It is a courtesy display; the server-side limit is what bounds spend.

## Tech stack

| Area      | What                                                      |
| --------- | --------------------------------------------------------- |
| Framework | Next.js 16.5 (App Router, static export), React 19.3      |
| Language  | TypeScript 6.0                                            |
| UI        | PrimeReact 10.9, PrimeIcons 7, PrimeFlex 4, React Icons 5 |
| Styling   | Tailwind CSS 4.1                                          |
| Backend   | Netlify Functions v2, `@netlify/blobs` 11                 |
| AI        | `openai` SDK 7 (Chat Completions)                         |
| Tests     | Vitest 5, Testing Library, happy-dom                      |
| Lint      | ESLint 10 (flat config, `eslint-config-next` 16)          |
| Runtime   | Node 26 (`.nvmrc`); `engines.node` is `>=24`              |
| Hosting   | Netlify (builds and deploys `main`)                       |

## Run it locally

You need Node 26 (`nvm use` reads `.nvmrc`) and the [Netlify CLI](https://docs.netlify.com/cli/get-started/) (`npm install -g netlify-cli`).

```bash
git clone https://github.com/XYIAN/kai.git
cd kai
nvm use
npm ci
cp .env.example .env    # then put your OpenAI API key in .env
netlify dev
```

Open the URL `netlify dev` prints (usually <http://localhost:8888>). It runs `next dev` behind a proxy and serves the chat function at `/.netlify/functions/chat`, with a local stand-in for Netlify Blobs.

Plain `npm run dev` (port 3000) also serves the page, but there is no chat endpoint there, so questions fail. Use `netlify dev` when you want to chat.

A question asked locally is a real OpenAI request on your key.

`netlify dev` applies the headers from `netlify.toml`, including the Content-Security-Policy, which does not allow `eval`. React in development mode uses `eval` for some debugging aids, so the browser console shows one error, "eval() is not supported in this environment". The page and chat work normally. The production build does not use `eval`, and the policy deliberately leaves out `'unsafe-eval'`.

### Environment variables

Set these in `.env` for local work and in Netlify for the deployed site. Only `OPENAI_API_KEY` is required. `npm run build` needs none of them.

| Variable                    | Default       | Purpose                                                                         |
| --------------------------- | ------------- | ------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`            | none          | OpenAI key used by the function. Required for chat.                             |
| `OPENAI_MODEL`              | `gpt-6-luna`  | Model the function calls. An invalid value falls back to the default.           |
| `CHAT_LIMIT_PER_IP_PER_DAY` | `12`          | Requests per visitor per UTC day.                                               |
| `CHAT_LIMIT_GLOBAL_PER_DAY` | `300`         | Requests for the whole site per UTC day.                                        |
| `ALLOWED_ORIGINS`           | none          | Extra allowed origins, comma separated, exact match (custom domain, branch deploy). |

### Commands

```bash
netlify dev          # page + chat function, for local work
npm run dev          # page only (no chat endpoint)
npm run build        # static export to out/
npm run lint         # ESLint
npx tsc --noEmit     # typecheck
npm test             # Vitest, single run
npm run test:watch   # Vitest, watch mode
```

CI runs install, lint, typecheck, test and build on every pull request and on pushes to `main`.

## Deployment

Netlify builds from this repository using `netlify.toml`:

- build command `npm run build`, publish directory `out`, functions in `netlify/functions`
- `NODE_VERSION = "26"`
- `/api/*` is redirected to `/.netlify/functions/*`; any other path without a matching file gets `404.html` with status 404
- security headers on every response, including a Content-Security-Policy (same-origin only) and a Permissions-Policy

There is no deploy script: Netlify builds and deploys from the repository.

Pushes to `main` deploy to production. Deploy previews are turned off for this site to save build minutes, so pull requests are checked by CI and locally with `netlify dev`. If previews are turned back on, the chat function already accepts their origin.

To host a copy of your own: create a Netlify site from the repository, set `OPENAI_API_KEY` in its environment variables, and change `SITE_NAME` and `PRODUCTION_ORIGINS` in `netlify/functions/chat.mjs` to your site's name and URL (or list your URL in `ALLOWED_ORIGINS`).

## Project structure

```
kai/
├── src/
│   ├── app/                  # App Router: layout.tsx, page.tsx, globals.css
│   ├── components/           # Chat, ChatInput, ChatMessage, WelcomeHero, PortfolioHeader,
│   │                         # QuestionsLeft, QuestionLimitDialog, Footer
│   ├── hooks/                # useUsageLimit (browser-side daily counter)
│   ├── lib/providers/        # PrimeReact and theme providers
│   ├── utils/                # api.ts (calls the function), errorMessages.ts, sounds.ts
│   ├── constants/            # social links
│   └── types/
├── netlify/
│   ├── functions/chat.mjs    # the chat function
│   └── lib/                  # guard.mjs (origin, body cap, rate limit), persona.mjs (system prompt)
├── tests/                    # Vitest: function, guards, useUsageLimit
├── public/                   # WebP background and logos, favicon set, sounds
├── .github/                  # CI workflow, Dependabot
├── netlify.toml
├── next.config.ts
└── .env.example
```

## Customization

- **Persona**: edit the system prompt in `netlify/lib/persona.mjs`.
- **Limits**: `LIMITS` in `netlify/functions/chat.mjs`, or the `CHAT_LIMIT_*` variables. The browser counter is `MAX_DAILY_QUESTIONS` in `src/hooks/useUsageLimit.ts`; keep it at or below the per-visitor server limit.
- **Styling**: global styles in `src/app/globals.css`, PrimeReact theme in `src/lib/providers/KaiThemeProvider.tsx`, Tailwind classes in the components.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Chat fails on `localhost:3000` | That is `next dev` alone. Use `netlify dev`. |
| `HTTP 403: origin not allowed` | The page is served from an origin the function does not know. Add it to `ALLOWED_ORIGINS`. |
| `HTTP 500: chat is not configured` | `OPENAI_API_KEY` is not set for the function. |
| 429 "Daily rate limit reached" | The per-visitor or site-wide daily cap was hit. It resets at 00:00 UTC. |
| 429 "OpenAI API rate limit or quota exceeded" | The OpenAI account is out of quota or rate limited. |
| `HTTP 502: OpenAI API rejected the request` | The key is wrong, or the account cannot use the model in `OPENAI_MODEL`. |
| `HTTP 503: chat is unavailable` | The rate-limit store could not be reached; the function refuses to call OpenAI without it. |
| Build fails on Netlify | Check that the build runs on Node 24 or newer (`NODE_VERSION` in `netlify.toml`). |
| Console error "eval() is not supported" under `netlify dev` | Expected: the Content-Security-Policy blocks React's development-only `eval`. Production is not affected. |

## License

[MIT](LICENSE)

## Contributing

This is a personal project for Kyle's portfolio. For questions or suggestions, please reach out directly.

---

Built with ❤️ by Kyle using Next.js, PrimeReact, and OpenAI
