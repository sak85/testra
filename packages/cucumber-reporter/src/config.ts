import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export interface ReporterConfig {
  apiBaseUrl: string;
  apiKey?: string;
  projectKey: string;
  /** Stable session across reruns; usually from env for CI */
  sessionId?: string;
  attemptNumber?: number;
  /** Optional explicit run key for idempotent start */
  clientRunKey?: string;
  configFile?: string;
  /** Max milliseconds to wait for API on shutdown */
  flushTimeoutMs: number;
  /** HTTP retry count for transient failures */
  maxRetries: number;
}

const ENV_PREFIX = "TEST_REPORTER_";

function readJsonIfExists(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function pickString(obj: Record<string, unknown> | null, key: string): string | undefined {
  if (!obj) return undefined;
  const v = obj[key];
  return typeof v === "string" ? v : undefined;
}

function pickNumber(obj: Record<string, unknown> | null, key: string): number | undefined {
  if (!obj) return undefined;
  const v = obj[key];
  return typeof v === "number" ? v : undefined;
}

/**
 * Merge order (lowest → highest precedence): defaults < package.json < config file < env
 */
export function loadConfig(cwd: string = process.cwd()): ReporterConfig {
  let pkg: Record<string, unknown> | null = null;
  try {
    const pkgPath = resolve(cwd, "package.json");
    pkg = readJsonIfExists(pkgPath);
  } catch {
    pkg = null;
  }

  const pkgSection =
    pkg && typeof pkg.testReporter === "object" && pkg.testReporter !== null
      ? (pkg.testReporter as Record<string, unknown>)
      : null;

  const filePath =
    process.env[`${ENV_PREFIX}CONFIG_FILE`] ??
    pickString(pkgSection, "configFile") ??
    resolve(cwd, "test-reporter.config.json");

  const fileCfg = readJsonIfExists(filePath);

  const apiBaseUrl =
    process.env[`${ENV_PREFIX}API_URL`] ??
    pickString(fileCfg, "apiBaseUrl") ??
    pickString(pkgSection, "apiBaseUrl") ??
    "http://127.0.0.1:3000";

  const apiKey =
    process.env[`${ENV_PREFIX}API_KEY`] ?? pickString(fileCfg, "apiKey") ?? pickString(pkgSection, "apiKey");

  const projectKey =
    process.env[`${ENV_PREFIX}PROJECT_KEY`] ??
    pickString(fileCfg, "projectKey") ??
    pickString(pkgSection, "projectKey") ??
    (typeof pkg?.name === "string" ? (pkg.name as string) : "default-project");

  const sessionId =
    process.env[`${ENV_PREFIX}SESSION_ID`] ??
    pickString(fileCfg, "sessionId") ??
    pickString(pkgSection, "sessionId");

  const rawAttempt = process.env[`${ENV_PREFIX}ATTEMPT_NUMBER`];
  const attemptFromEnv =
    rawAttempt !== undefined && rawAttempt !== ""
      ? Number(rawAttempt)
      : undefined;
  const attemptNumber =
    (attemptFromEnv !== undefined && !Number.isNaN(attemptFromEnv) ? attemptFromEnv : undefined) ??
    pickNumber(fileCfg, "attemptNumber") ??
    pickNumber(pkgSection, "attemptNumber");

  const clientRunKey =
    process.env[`${ENV_PREFIX}CLIENT_RUN_KEY`] ??
    pickString(fileCfg, "clientRunKey") ??
    pickString(pkgSection, "clientRunKey");

  const rawFlush = process.env[`${ENV_PREFIX}FLUSH_TIMEOUT_MS`];
  const flushFromEnv =
    rawFlush !== undefined && rawFlush !== "" ? Number(rawFlush) : undefined;
  const flushTimeoutMs =
    (flushFromEnv !== undefined && !Number.isNaN(flushFromEnv) ? flushFromEnv : undefined) ??
    pickNumber(fileCfg, "flushTimeoutMs") ??
    pickNumber(pkgSection, "flushTimeoutMs") ??
    15_000;

  const rawRetries = process.env[`${ENV_PREFIX}MAX_RETRIES`];
  const retriesFromEnv =
    rawRetries !== undefined && rawRetries !== "" ? Number(rawRetries) : undefined;
  const maxRetries =
    (retriesFromEnv !== undefined && !Number.isNaN(retriesFromEnv) ? retriesFromEnv : undefined) ??
    pickNumber(fileCfg, "maxRetries") ??
    pickNumber(pkgSection, "maxRetries") ??
    5;

  return {
    apiBaseUrl: apiBaseUrl.replace(/\/$/, ""),
    apiKey,
    projectKey,
    sessionId,
    attemptNumber: attemptNumber && attemptNumber > 0 ? attemptNumber : undefined,
    clientRunKey,
    configFile: filePath,
    flushTimeoutMs,
    maxRetries,
  };
}

/** Resolve published package root for examples that use file: workspace */
export function tryReadPackageName(cwd: string): string | undefined {
  try {
    const p = resolve(cwd, "package.json");
    const j = JSON.parse(readFileSync(p, "utf8")) as { name?: string };
    return j.name;
  } catch {
    return undefined;
  }
}
