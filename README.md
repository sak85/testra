# Testra Platform

Monorepo for **Testra**: a Cucumber.js reporting stack where the formatter streams structured results to **Testra API** (NestJS + MongoDB today, swappable later), and **Testra UI** (React) shows live progress and history.

## Architecture

| Layer | Responsibility |
| --- | --- |
| **`@test-reporter/cucumber-reporter`** | Subscribes to Cucumber message `envelope` events, maps them to shared DTOs, batches progress to **Testra API**, handles retries and graceful degradation if the API is down. |
| **`@test-reporter/shared-types`** | Versioned JSON contracts (`schemaVersion`) shared by reporter, **Testra API**, and **Testra UI**. |
| **`@test-reporter/api`** | **Testra API**: HTTP ingestion (`/api/v1/runs/*`), `RunRepository` abstraction with a Mongoose implementation, Socket.IO gateway on `/realtime` for live updates. |
| **`@test-reporter/web`** | **Testra UI** (Vite + React): active runs, history, session timeline, failed scenarios, live payload inspection. |

**Identity model**

- **`sessionId`**: stable logical run (reruns reuse it via `TEST_REPORTER_SESSION_ID` or API response).
- **`attemptNumber`**: increments per rerun; each attempt is stored as its own `run_attempts` document.
- **`runAttemptId`**: Mongo document id for a single execution; **Testra UI** aggregates attempts under one session.

**Extensibility**

- Swap persistence by implementing `RunRepository` (e.g. AWS DocumentDB-compatible driver or DynamoDB) without changing HTTP contracts.
- Add JVM/Ruby reporters later by emitting the same DTOs over HTTP.
- Increase `schemaVersion` when breaking payloads; v1 keeps the surface small on purpose.

## Why this stack

- **pnpm workspaces**: fast installs, strict linking, natural fit for a small platform monorepo.
- **TypeScript end-to-end**: one language for reporter, API, and UI typings via `shared-types`.
- **NestJS**: structured modules, DI for `RunRepository` and `RunsGateway`, first-class WebSocket support.
- **MongoDB + Mongoose**: flexible nested scenario/step documents; DocumentDB is API-compatible for a later migration.
- **React + Vite**: lightweight SPA for dashboards without SSR complexity in v1.
- **Socket.IO**: simple rooms per `sessionId` for progress fan-out.

## Repository layout

```
testra-platform/
├── packages/
│   ├── cucumber-reporter/     # Cucumber formatter → API client
│   └── shared-types/          # DTOs + schema version
├── apps/
│   ├── api/                   # NestJS + Mongo + Socket.IO
│   └── web/                   # Vite React dashboard
├── examples/
│   └── cucumber-sample/       # Demo feature + steps
├── docker-compose.yml         # Local MongoDB
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

## Prerequisites

- Node.js 20+
- pnpm 9 (`corepack enable && corepack prepare pnpm@9.14.2 --activate`)

## Setup

```bash
pnpm install
pnpm run build
docker compose up -d mongo
MONGODB_URI=mongodb://127.0.0.1:27017/test_reporter pnpm dev:api
```

In another terminal:

```bash
pnpm dev:web
```

Run the sample Cucumber project (API must be reachable):

```bash
pnpm --filter cucumber-sample test:reported
```

Open **Testra UI** at [http://localhost:5173](http://localhost:5173).

## Scripts

| Script | Description |
| --- | --- |
| `pnpm install` | Install all workspace dependencies |
| `pnpm run build` | Build packages and apps |
| `pnpm run dev` | Run API + web in watch mode (parallel) |
| `pnpm dev:api` | API only (`nest start --watch`) |
| `pnpm dev:web` | Web only (`vite`) |
| `pnpm run test` | Run tests in workspaces (add suites over time) |
| `pnpm run start:api` | Production API (`node dist/main.js` after build) |
| `pnpm run start:web` | Preview built static UI |

## Using the reporter in another project

Publish or `pnpm link` `@test-reporter/cucumber-reporter`, then:

```bash
npm install @test-reporter/cucumber-reporter
cucumber-js --format @test-reporter/cucumber-reporter
```

(Replace the scope with your org when publishing, e.g. `@company/cucumber-test-reporter`.)

### Configuration (precedence: defaults → `package.json` → config file → environment)

**`package.json`**

```json
{
  "testReporter": {
    "apiBaseUrl": "http://localhost:3000",
    "projectKey": "checkout-e2e",
    "sessionId": "optional-stable-session"
  }
}
```

**`test-reporter.config.json`**

```json
{
  "apiBaseUrl": "http://localhost:3000",
  "projectKey": "checkout-e2e",
  "maxRetries": 5
}
```

**Environment**

| Variable | Purpose |
| --- | --- |
| `TEST_REPORTER_API_URL` | API origin (no trailing slash required) |
| `TEST_REPORTER_API_KEY` | Optional bearer token |
| `TEST_REPORTER_PROJECT_KEY` | Logical project identifier |
| `TEST_REPORTER_SESSION_ID` | Stable session for reruns |
| `TEST_REPORTER_ATTEMPT_NUMBER` | Attempt counter for reruns |
| `TEST_REPORTER_CLIENT_RUN_KEY` | Idempotent start key |
| `TEST_REPORTER_CONFIG_FILE` | Path to JSON config |
| `TEST_REPORTER_MAX_RETRIES` | HTTP retry budget |
| `TEST_REPORTER_FLUSH_TIMEOUT_MS` | Final flush deadline |

### Reruns

Each new execution is stored as an **attempt** under a **`sessionId`**. Older attempts stay in the database; **Testra UI** shows a timeline per session. To add another attempt for the same logical run, the reporter must send the **same** `TEST_REPORTER_SESSION_ID` and the **next** `TEST_REPORTER_ATTEMPT_NUMBER`.

#### Option A — Rerun from a previous execution id (`runAttemptId`)

The **execution id** is the MongoDB id of one run attempt (shown in the web UI and in API responses as `runAttemptId`). It ties the next Cucumber run to the **same session** as that execution.

1. Call **Testra API** (or use **Testra UI** — **“Rerun command (this execution)”** after selecting an attempt):

   ```bash
   curl -s -X POST "http://127.0.0.1:3000/api/v1/runs/attempt/<RUN_ATTEMPT_ID>/prepare-rerun"
   ```

   The JSON response includes `envSnippet` (one line) and `shellBlock` (exports + a sample `cucumber-js` line).

2. Export the variables and run Cucumber (example):

   ```bash
   export TEST_REPORTER_SESSION_ID="<sessionId from response>"
   export TEST_REPORTER_ATTEMPT_NUMBER="<nextAttemptNumber from response>"
   export TEST_REPORTER_PROJECT_KEY="<projectKey from response>"
   cucumber-js --config cucumber.mjs
   ```

   The reporter opens **attempt N+1** on that session; results appear under the same session in **Testra UI** with an updated timeline.

#### Option B — Failed-only hints (latest attempt in a session)

`POST /api/v1/runs/session/:sessionId/rerun-failed` returns `nextAttemptNumber` and failed scenario metadata (e.g. suggested tags). Narrow your Cucumber run, then set `TEST_REPORTER_SESSION_ID` and `TEST_REPORTER_ATTEMPT_NUMBER` as in Option A.

## Testra API highlights

- `POST /api/v1/runs/start` — begin or resume an attempt (idempotent on `sessionId+attemptNumber+projectKey` or `clientRunKey`).
- `PATCH /api/v1/runs/progress` — replace scenario snapshot for an attempt (v1 sends full scenario list from the reporter each flush).
- `POST /api/v1/runs/complete` — finalize status and timestamps.
- `GET /api/v1/runs/stats` — aggregate counts (runs, sessions, scenario rows, pass/fail/skip); optional `?projectKey=`.
- `GET /api/v1/runs/active` / `history` — lists for **Testra UI**.
- `GET /api/v1/runs/session/:sessionId` — attempts timeline.
- `GET /api/v1/runs/attempt/:runAttemptId` — scenario-level detail.
- `POST /api/v1/runs/attempt/:runAttemptId/prepare-rerun` — env snippet for the next attempt on the same session as that execution.
- Socket.IO namespace `/realtime`, event `subscribe` with `{ sessionId }`, server emits `run:progress`.

## Error handling (v1)

| Scenario | Behavior |
| --- | --- |
| API down | Reporter logs and continues the local Cucumber run without blocking. |
| Network blips | Exponential backoff retries on 5xx / network errors. |
| Duplicate keys | Mongo duplicate key → HTTP 409; reporter surfaces `ApiError`. |
| Partial results | Progress patches may arrive out of order; v1 replaces the scenario list per patch (reporter sends full snapshot). |
| Large attachments | Base64 in JSON is intentionally limited; failed/missing bodies are logged and skipped. |

## Environment variables (Testra API)

| Variable | Default |
| --- | --- |
| `PORT` | `3000` |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/test_reporter` |
| `CORS_ORIGIN` | `http://localhost:5173` |

## License

Private / unlicensed starter — adjust for your organization.
