# Meanwhile Web (`/apps/web`)

React + TypeScript + Vite frontend for **Meanwhile** ("A waiting list that waits with you").

## Environment Variables

Configure these in `.env` (or `.env.local`) for local development:

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_MODE` | `http` | Set to `http` to connect to the live backend API (`http://localhost:8000` via Vite proxy or `server.ts` on `:3000`), or `mock` for standalone frontend mode. |
| `VITE_API_BASE_URL` | `/api` | Base URL prefix for API calls. |
| `VITE_MOCK_AUTH` | `true` | Shows the preview mock sign-in selector on the login screen. |
| `VITE_DEMO_MODE` | `true` | Enables the `/demo` co-innovation console route. |
| `VITE_DEMO_KEY` | *(empty)* | Optional `X-Demo-Key` header sent to `/api/demo/*` when configured on the backend. |

## Running with the Live API (`VITE_API_MODE=http`)

1. Start the backend API on `http://localhost:8000` (FastAPI via `uvicorn app.main:app --reload --port 8000`) or run the integrated preview server from the repository root (`npm run dev` on port `3000`).
2. When running `/apps/web` standalone (`npm run dev` on port `5173`), `vite.config.ts` automatically proxies `/api/*` requests to `http://localhost:8000`.
3. Set `VITE_API_MODE=http` and `VITE_API_BASE_URL=/api`.

## Mock Mode Behavior

- Authentication uses `/api/auth/mock-login` with an explicit in-app banner noting preview sign-in.
- The JWT Bearer token is held strictly in JS memory (never written to `localStorage`).
- ServiceNow and Groq adapters operate in deterministic mock mode (`SN_MODE=mock`, `GROQ_MODE=mock`) until switched to `live` in `.env` or via the `/demo` console toggles.
- The Urgent Help screen (`/urgent`) loads bundled Indian national helplines (`112`, Tele-MANAS `14416` / `1800-891-4416`, KIRAN `1800-599-0019`) with zero network calls.

## Quality Commands

```bash
npm run lint
npm run typecheck
npm run format:check
npm test
npm run build
```
