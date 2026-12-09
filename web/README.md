# CDC Board — Web App

Next.js 16 (App Router) + Neon Postgres 18 backend powering [cdc-board.vercel.app](https://cdc-board.vercel.app).

See the root [README.md](../README.md) for the full architecture diagram, crowd-sync protocol, and live metrics.

## Commands (`pnpm`)

```bash
cp .env.example .env.local
pnpm install
pnpm dev
pnpm exec tsc --noEmit
pnpm exec eslint app lib
pnpm exec vitest run
```
