# ClipWeave · YouTube Queue

A personal research library that turns saved YouTube playlists into a searchable, prioritized watch queue. The AI pipeline adds summaries and topic labels, then groups related videos so a growing backlog becomes easier to explore.

```mermaid
flowchart LR
  Y[YouTube playlist sync] --> T[Transcript or description fallback]
  T --> C[Claude tool-use summaries and topic tags]
  C --> V[Voyage 512-dimensional embeddings]
  V --> P[PostgreSQL + pgvector]
  P --> G[Greedy cosine-centroid clustering]
  G --> L[Claude cluster labels]
```

## Architecture and tradeoffs

- **Next.js 16 App Router + React 19 + TypeScript** provides the dashboard and API. Drizzle maps PostgreSQL records; pgvector stores the embeddings.
- **Structured AI output:** Claude is required to call a summary tool. Runtime validation rejects empty summaries, malformed tags, and duplicate labels. Summary topics are separate from the user's manually assigned tags.
- **Resumable enrichment:** already processed and unavailable videos are skipped; force processing is explicit. Errors are recorded per video. Transcript failures fall back to descriptions, with provenance stored alongside the summary.
- **Clustering:** the production algorithm assigns each video to the most similar eligible centroid at a default cosine threshold of 0.78. It is greedy, order-dependent, single-membership, and computes in memory. Groups smaller than two are omitted from persisted clusters. This keeps the implementation inspectable for a personal collection; it is not a scalable approximate-nearest-neighbor service.
- **Operational limits:** post-sync AI work currently runs in-process without a durable job queue. Serverless termination can interrupt it; the protected batch endpoint retries unprocessed items. Cluster replacement is not transactional and concurrent recomputes are not serialized. A durable worker and atomic cluster publication are future production improvements.

## Local setup

Use Node.js 22.13+ and PostgreSQL with the pgvector extension available.

```sh
npm ci
cp .env.example .env.local
```

Set `DATABASE_URL`, `YOUTUBE_API_KEY`, and a strong `API_SECRET` privately in `.env.local`. Generate the latter with `openssl rand -hex 32`. `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY` enable AI enrichment; without both, enrichment skips gracefully. The example file lists model overrides.

Next.js loads `.env.local` for the app. Database CLI scripts also need those variables exported in the shell. The following commands modify only the database you configure:

```sh
npm run db:bootstrap
npm run db:push
npm run dev
```

Open `http://localhost:3000`, sign in with browser username **queue** and your `API_SECRET` as the password, then add a public/unlisted playlist in Settings and sync it. Private playlists require a separate OAuth integration that is not implemented.

## Authentication

Every API handler checks credentials before parsing a body or accessing data. Missing/blank configuration returns **503**; absent or invalid credentials return **401**. Browser pages use a Basic-auth challenge, and browser requests reuse those credentials. Serve deployments over HTTPS and keep `API_SECRET` server-side—never in a `NEXT_PUBLIC_` variable or client bundle.

API clients may use `Authorization: Bearer <API_SECRET>`. An optional, separate `CRON_SECRET` bearer token is accepted **only** by POST `/api/sync`, `/api/ai/videos/process-batch`, and `/api/ai/clusters/recompute`. It does not unlock other routes. Cross-origin writes using cached browser credentials are rejected. This is single-user shared-secret authentication, not user accounts, roles, or per-user data isolation. Rotating the secret invalidates the browser's cached password.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run eval
npm run build
npm run test:production
```

CI runs a full dependency audit and all six checks on pull requests and pushes to `main`, without database credentials or paid API calls. Tests cover all exported API handlers' fail-closed behavior, valid credential routing, cron scope, cross-origin protection, enrichment stages/failures, output validation, clustering, and YouTube mapping. `test:production` starts the built app on localhost and checks browser authentication, API/cron scopes, cross-origin rejection, and async route parameters over HTTP. Database persistence and live provider integration are not exercised by the offline suite. Use the normal `NODE_ENV=production` for production builds; avoid custom `NODE_ENV` values.

## Golden-set evaluations

`npm run eval` replays six hand-authored synthetic examples spanning database indexes, bread fermentation, and Rust borrowing. It uses the production summary validator and clustering algorithm with deterministic reference outputs and illustrative three-dimensional vectors. This offline mode is a regression check of the harness and algorithm, **not a measurement of current Claude/Voyage quality**.

Metrics include exact canonical-topic precision/recall, rubric proxies for required-concept coverage, concise prose and forbidden claims, and pairwise clustering precision/recall/F1. The gate requires topic precision/recall >= 0.75, concept coverage >= 0.90, clustering F1 >= 0.90, and all prose/forbidden-claim checks passing. Tests deliberately degrade examples to verify that the metrics detect failures. Concept matching is lexical; it can miss synonyms and cannot prove factual faithfulness.

To assess a new system, provide a JSON object keyed by the six IDs in `evals/golden.json`, each containing `summary`, `key_topics`, and `embedding`:

```sh
npm run eval -- --candidates /path/to/candidates.json
```

Or explicitly run live generation (paid provider calls, no database writes) with both provider keys exported in your shell:

```sh
npm run eval -- --live
```

Live mode generates summaries/tags through Claude and real 512-dimensional Voyage embeddings. Review failures and the per-example rubric alongside the source input; expand the set before treating these small-sample scores as representative. The suite intentionally does not fetch private videos or personal data.

## Dependency maintenance

`npm audit` must pass with no known advisories, including development dependencies.
The Anthropic SDK is pinned to a patched 0.91.x-compatible range. Two scoped npm
`overrides` replace vulnerable esbuild dependencies: `@esbuild-kit/core-utils`
uses patched 0.25.x, and `tsx` uses patched 0.28.x. Drizzle Kit stays on its stable
release. Remove each override once its upstream dependency range includes a safe
version. Offline compatibility tests exercise TypeScript transformation and
Drizzle SQL generation without connecting to a database, plus the SDK's structured
tool request/response path with a mocked transport.
