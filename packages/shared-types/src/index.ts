/**
 * Shared contracts between the Cucumber reporter, API, and web UI.
 * Extension point: add provider-specific envelopes without breaking v1 clients
 * by versioning payloads (`schemaVersion`) when introducing breaking changes.
 */

export const SCHEMA_VERSION = 1 as const;

export type ScenarioStatus = "passed" | "failed" | "skipped" | "pending" | "unknown";

export type RunStatus = "queued" | "running" | "completed" | "failed" | "aborted";

export interface EnvironmentMetadata {
  ci?: string;
  branch?: string;
  commit?: string;
  browser?: string;
  os?: string;
  nodeVersion?: string;
  cucumberVersion?: string;
  /** Free-form labels (e.g. suite name, grid session id) */
  labels?: Record<string, string>;
}

export interface AttachmentRef {
  id: string;
  filename: string;
  mimeType: string;
  /** Base64 for small screenshots; larger files should use upload URL flow in future */
  dataBase64?: string;
  url?: string;
}

export interface StepResult {
  keyword: string;
  text: string;
  status: ScenarioStatus;
  durationMs?: number;
  errorMessage?: string;
  stackTrace?: string;
}

export interface ScenarioResultPayload {
  featureUri: string;
  featureName: string;
  scenarioName: string;
  pickleId?: string;
  tags: string[];
  status: ScenarioStatus;
  durationMs?: number;
  steps: StepResult[];
  errorMessage?: string;
  stackTrace?: string;
  attachments: AttachmentRef[];
  startedAt?: string;
  finishedAt?: string;
}

/** Start or continue a logical session (stable across reruns). */
export interface StartRunRequest {
  schemaVersion: typeof SCHEMA_VERSION;
  sessionId?: string;
  /** Idempotency: if client sends same clientRunKey, server may return existing attempt */
  clientRunKey?: string;
  projectKey: string;
  attemptNumber?: number;
  environment?: EnvironmentMetadata;
}

export interface StartRunResponse {
  sessionId: string;
  runAttemptId: string;
  attemptNumber: number;
  /** True if server reused an existing in-flight attempt (duplicate guard) */
  resumed: boolean;
}

export interface RunProgressPatch {
  schemaVersion: typeof SCHEMA_VERSION;
  sessionId: string;
  runAttemptId: string;
  status: RunStatus;
  summary?: {
    passed: number;
    failed: number;
    skipped: number;
    pending: number;
    total: number;
  };
  scenarios?: ScenarioResultPayload[];
  /** Partial scenario updates by pickleId or composite key */
  scenarioUpdates?: Partial<ScenarioResultPayload> & {
    pickleId?: string;
    featureUri?: string;
    scenarioName?: string;
  }[];
  emittedAt: string;
}

export interface CompleteRunRequest {
  schemaVersion: typeof SCHEMA_VERSION;
  sessionId: string;
  runAttemptId: string;
  finalStatus: RunStatus;
  finishedAt: string;
}

export interface RerunFailedResponse {
  sessionId: string;
  nextAttemptNumber: number;
  failedScenarios: {
    featureUri: string;
    scenarioName: string;
    pickleId?: string;
    tags: string[];
  }[];
  /** Suggested Cucumber expression for tags (informational) */
  suggestedTagExpression?: string;
}

export interface RunAttemptSummary {
  runAttemptId: string;
  sessionId: string;
  attemptNumber: number;
  projectKey: string;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  environment: EnvironmentMetadata;
  summary: {
    passed: number;
    failed: number;
    skipped: number;
    pending: number;
    total: number;
  };
}

export interface SessionDetailResponse {
  sessionId: string;
  projectKey: string;
  attempts: RunAttemptSummary[];
  latestAttempt: RunAttemptSummary | null;
}

/** Full attempt payload including scenario rows (for dashboards). */
export interface RunAttemptDetail extends RunAttemptSummary {
  scenarios: ScenarioResultPayload[];
}

/** Aggregated counters for the dashboard (all attempts in DB, optionally filtered by project). */
export interface DashboardStatsResponse {
  totalRunAttempts: number;
  totalSessions: number;
  /** Sum of scenario rows recorded per attempt (`summary.total`). */
  totalScenarioRuns: number;
  totalPassed: number;
  totalFailed: number;
  totalSkipped: number;
  totalPending: number;
}

/**
 * Use after a previous execution to start the next attempt on the same session
 * (results stay grouped under the same session in the UI).
 */
export interface RerunFromAttemptResponse {
  /** Mongo id of the run you based this rerun on (for your records). */
  baseRunAttemptId: string;
  sessionId: string;
  projectKey: string;
  nextAttemptNumber: number;
  /** One line for inline use. */
  envSnippet: string;
  /** Multi-line export block + placeholder cucumber command. */
  shellBlock: string;
}
