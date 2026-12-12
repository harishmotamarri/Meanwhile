# Vercel demo deployment

The root Vite app and `apps/api` FastAPI backend are deployed together as Vercel
Services. From the repository root, `npm run deploy` creates a Preview
deployment; `npm run deploy:prod` targets Production. Both commands update the
linked Vercel project to the Services framework and use the latest Vercel CLI.

Before deploying, add these environment variables to the Vercel project for the
environments you will use:

- `APP_ENV=production`
- `DEMO_MODE=true`
- `MOCK_AUTH=true`
- `SN_MODE=mock`
- `GROQ_MODE=live`
- `GROQ_API_KEY` (add it as a secret in Vercel; do not commit or upload `.env`)
- `GROQ_MODEL=openai/gpt-oss-120b`
- `JWT_SECRET` (use a stable, randomly generated secret)

The `.vercelignore` file excludes local environment files so the Groq key is not
included in the deployment. Vercel rewrites `/api/*` to FastAPI and other paths
to the Vite frontend.

This deployment is for the hackathon demo only. The API currently keeps users,
requests, waitlists, notifications, and scheduler state in process memory.
Vercel may create or restart API instances, so that state can reset or differ
between requests. Use persistent storage and a durable scheduler before using
this deployment for real student data.
