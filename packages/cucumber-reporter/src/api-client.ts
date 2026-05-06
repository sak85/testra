import type {
  CompleteRunRequest,
  RunProgressPatch,
  StartRunRequest,
  StartRunResponse,
} from "@test-reporter/shared-types";
import { SCHEMA_VERSION as V } from "@test-reporter/shared-types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function isTransient(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export class ReporterApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    private readonly maxRetries: number,
  ) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.apiKey) h.authorization = `Bearer ${this.apiKey}`;
    return h;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    let attempt = 0;
    let lastErr: unknown;
    const url = `${this.baseUrl}${path}`;

    while (attempt <= this.maxRetries) {
      try {
        const res = await fetch(url, {
          method,
          headers: this.headers(),
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });

        const text = await res.text();
        if (res.ok) {
          return text ? (JSON.parse(text) as T) : (undefined as T);
        }

        if (res.status === 409) {
          throw new ApiError("Conflict / duplicate run", res.status, text);
        }

        if (isTransient(res.status) && attempt < this.maxRetries) {
          const backoff = Math.min(5000, 250 * 2 ** attempt);
          await sleep(backoff);
          attempt += 1;
          continue;
        }

        throw new ApiError(`API error ${res.status}`, res.status, text);
      } catch (e) {
        lastErr = e;
        if (e instanceof ApiError && !isTransient(e.status)) throw e;
        if (attempt >= this.maxRetries) break;
        const backoff = Math.min(5000, 250 * 2 ** attempt);
        await sleep(backoff);
        attempt += 1;
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new Error("Reporter API request failed after retries");
  }

  async startRun(req: Omit<StartRunRequest, "schemaVersion">): Promise<StartRunResponse> {
    const body: StartRunRequest = { ...req, schemaVersion: V };
    return this.request<StartRunResponse>("POST", "/api/v1/runs/start", body);
  }

  async patchProgress(patch: Omit<RunProgressPatch, "schemaVersion">): Promise<void> {
    const body: RunProgressPatch = { ...patch, schemaVersion: V };
    await this.request("PATCH", "/api/v1/runs/progress", body);
  }

  async completeRun(req: Omit<CompleteRunRequest, "schemaVersion">): Promise<void> {
    const body: CompleteRunRequest = { ...req, schemaVersion: V };
    await this.request("POST", "/api/v1/runs/complete", body);
  }
}
