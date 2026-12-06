# Balikbayan Box

Pack the box before the weight limit (and the relatives) get you.

A 3-minute browser game rendered with real-time shaders. You get a random pile of pasalubong, a 40 kg limit, and a group chat that keeps adding requests. Seal it, weigh it, share the result.

- **Play:** https://box.acbalaga.dev (coming soon)
- **Spec:** [docs/SPEC.md](docs/SPEC.md)
- **For Claude Code:** [CLAUDE.md](CLAUDE.md)

Built by Fred with Claude. Part of [acbalaga.dev](https://acbalaga.dev), a collection of fun builds made with AI.

## Develop

Node 22.12 or later.

```
npm ci
npm test          # all workspace tests
npm run typecheck
npm run sim       # pile stats across 10,000 seeds
npm run build     # client to apps/web/dist
npm run budget    # size budget from the spec
npm run serve     # built client + API through wrangler, local D1, real headers
npm run e2e       # browser smoke test and scripted attacks
npm run dev --workspace @balikbayan/web   # Vite dev server (no API: use serve to play a full run)
```

Add `?dev` to the URL for the playtest panel (and `&seed=123` to force a practice seed, which is never submitted).

`npm run serve` copies `apps/worker/.dev.vars.example` to `.dev.vars` on first run. It holds a dummy HMAC key and Cloudflare's published Turnstile test keys, which the Worker refuses on any host but localhost.

## Deploy

Workers Builds deploys `main` with `npm run deploy` (deploy, then apply D1 migrations). Because the new code goes live a few seconds before a migration runs, migrations must be additive: add tables and columns, never drop or rename in the same release.
