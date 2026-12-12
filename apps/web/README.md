# Meanwhile Web (`/apps/web`)

React + TypeScript + Vite frontend for **Meanwhile** ("A waiting list that waits with you").

## Environment Variables

Configure these in `.env` (or `.env.local`) for local development:

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_MODE` | `http` | Set to `http` to connect to the FastAPI backend API (`http://localhost:8000` via Vite proxy), or `mock` for standalone frontend mode. |
| `VITE_API_BASE_URL` | `/api` | Base URL prefix for API calls. |
| `VITE_MOCK_AUTH` | `true` | Shows the preview mock sign-in selector on the login screen. |
| `VITE_DEMO_KEY` | *(empty)* | Optional `X-Demo-Key` header sent to `/api/demo/*` when configured on the backend. |

## Running with the Live API (`VITE_API_MODE=http`)

From the repository root, run `npm run dev:all` to start the FastAPI backend
on port `8000` and the Vite frontend on port `5173`. The Vite dev server proxies
`/api/*` requests to FastAPI. This requires `uv` to be installed.

For Vercel deployment instructions, see [deployment-vercel.md](../../docs/deployment-vercel.md).

## Mock Mode Behavior

- Authentication uses `/api/auth/mock-login` with an explicit in-app banner noting preview sign-in.
- The JWT Bearer token is retained in browser storage and restored on startup; signing out clears it. The token remains subject to backend expiry.
- ServiceNow remains in mock mode by default. Groq uses live mode when `GROQ_API_KEY` is configured; set `GROQ_MODE=mock` only for local demos. Live Groq errors are surfaced instead of being replaced by local heuristic results. The interactive frontend demo console has been removed.
- The Urgent Help screen (`/urgent`) loads bundled Indian national helplines (`112`, Tele-MANAS `14416` / `1800-891-4416`, KIRAN `1800-599-0019`) with zero network calls.

## Quality Commands

```bash
npm run lint
npm run typecheck
npm run format:check
npm test
npm run build
```
