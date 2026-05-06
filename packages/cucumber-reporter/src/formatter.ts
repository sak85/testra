import { Formatter, type IFormatterOptions } from "@cucumber/cucumber";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import type * as messages from "@cucumber/messages";
import { AttachmentContentEncoding, TestStepResultStatus } from "@cucumber/messages";
import type {
  AttachmentRef,
  EnvironmentMetadata,
  RunProgressPatch,
  RunStatus,
  ScenarioResultPayload,
  ScenarioStatus,
  StepResult,
} from "@test-reporter/shared-types";
import { ApiError, ReporterApiClient } from "./api-client.js";
import { loadConfig } from "./config.js";

const require = createRequire(import.meta.url);

function cucumberVersion(): string | undefined {
  try {
    return require("@cucumber/cucumber/package.json").version as string;
  } catch {
    return undefined;
  }
}

function mapStatus(status: TestStepResultStatus | undefined): ScenarioStatus {
  switch (status) {
    case TestStepResultStatus.PASSED:
      return "passed";
    case TestStepResultStatus.FAILED:
      return "failed";
    case TestStepResultStatus.SKIPPED:
      return "skipped";
    case TestStepResultStatus.PENDING:
    case TestStepResultStatus.UNDEFINED:
      return "pending";
    default:
      return "unknown";
  }
}

function scenarioStatusFromSteps(steps: StepResult[]): ScenarioStatus {
  if (steps.some((s) => s.status === "failed")) return "failed";
  if (steps.some((s) => s.status === "pending" || s.status === "unknown")) return "pending";
  if (steps.length > 0 && steps.every((s) => s.status === "skipped")) return "skipped";
  if (steps.length > 0 && steps.every((s) => s.status === "passed")) return "passed";
  return "unknown";
}

interface ActiveCase {
  pickleId: string;
  testCaseId: string;
  testCaseStartedId: string;
  steps: StepResult[];
  attachments: AttachmentRef[];
  startedAt: Date;
}

export default class TestReporterFormatter extends Formatter {
  private readonly client: ReporterApiClient;
  private readonly apiBaseUrl: string;
  private readonly projectKey: string;
  private readonly cfgSessionId?: string;
  private readonly cfgClientRunKey?: string;
  private readonly flushTimeoutMs: number;
  private sessionId: string | null = null;
  private runAttemptId: string | null = null;
  private attemptNumber = 1;
  private readonly environment: EnvironmentMetadata;
  private readonly scenarios: ScenarioResultPayload[] = [];
  private readonly pickles = new Map<string, messages.Pickle>();
  private readonly gherkinByUri = new Map<string, messages.GherkinDocument>();
  private readonly testCases = new Map<string, messages.TestCase>();
  /** Cucumber can emit testCaseStarted before testCase; queue until testCase arrives. */
  private readonly pendingCaseStarts = new Map<string, messages.TestCaseStarted[]>();
  private readonly activeByStartedId = new Map<string, ActiveCase>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private startPromise: Promise<void> | null = null;
  private backendUnavailable = false;
  private finalized = false;
  /** Cucumber awaits `finished()` immediately after the run; serialize async envelope work so DB flush is not lost. */
  private envelopeWork: Promise<void> = Promise.resolve();

  constructor(options: IFormatterOptions) {
    super(options);
    const cfg = loadConfig(process.cwd());
    this.apiBaseUrl = cfg.apiBaseUrl;
    this.client = new ReporterApiClient(cfg.apiBaseUrl, cfg.apiKey, cfg.maxRetries);
    this.projectKey = cfg.projectKey;
    this.cfgSessionId = cfg.sessionId;
    this.cfgClientRunKey = cfg.clientRunKey;
    this.attemptNumber = cfg.attemptNumber ?? 1;
    this.flushTimeoutMs = cfg.flushTimeoutMs;
    this.environment = {
      nodeVersion: process.version,
      cucumberVersion: cucumberVersion(),
      browser: process.env.TEST_REPORTER_BROWSER,
      os: `${process.platform} ${process.arch}`,
      labels: { cwd: process.cwd() },
    };

    options.eventBroadcaster.on("envelope", (envelope: messages.Envelope) => {
      this.enqueueEnvelope(() => this.onEnvelope(envelope));
    });

    this.log(`Testra API → ${cfg.apiBaseUrl} (project=${this.projectKey})\n`);
    console.error(`[testra-api] Reporting to ${cfg.apiBaseUrl} (project=${this.projectKey})`);
  }

  private enqueueEnvelope(handler: () => Promise<void>): void {
    this.envelopeWork = this.envelopeWork
      .then(() => handler())
      .catch((err) => {
        console.error("[testra-api] envelope processing error:", err);
      });
  }

  /** Called by Cucumber after the run — wait for all envelopes, then flush to the API. */
  async finished(): Promise<void> {
    await this.envelopeWork;
    await this.finalize();
    await super.finished();
  }

  private featureNameForUri(uri: string): string {
    const doc = this.gherkinByUri.get(uri);
    const feature = doc?.feature;
    return feature?.name ?? uri;
  }

  private activateTestCaseStarted(t: messages.TestCaseStarted): void {
    const tc = this.testCases.get(t.testCaseId);
    if (!tc) return;
    this.activeByStartedId.set(t.id, {
      pickleId: tc.pickleId,
      testCaseId: t.testCaseId,
      testCaseStartedId: t.id,
      steps: [],
      attachments: [],
      startedAt: new Date(),
    });
  }

  /** If testCase is not known yet, Cucumber may send testCaseStarted first — queue and flush when testCase arrives. */
  private onTestCaseStartedMessage(t: messages.TestCaseStarted): void {
    if (this.testCases.has(t.testCaseId)) {
      this.activateTestCaseStarted(t);
      return;
    }
    const q = this.pendingCaseStarts.get(t.testCaseId) ?? [];
    q.push(t);
    this.pendingCaseStarts.set(t.testCaseId, q);
  }

  private flushPendingTestCaseStarts(testCaseId: string): void {
    const pending = this.pendingCaseStarts.get(testCaseId);
    if (!pending?.length) return;
    this.pendingCaseStarts.delete(testCaseId);
    for (const t of pending) {
      this.activateTestCaseStarted(t);
    }
  }

  private ensureStarted(): Promise<void> {
    if (!this.startPromise) {
      this.startPromise = this.bootstrap();
    }
    return this.startPromise;
  }

  private async bootstrap(): Promise<void> {
    try {
      const res = await this.client.startRun({
        sessionId: this.cfgSessionId,
        clientRunKey: this.cfgClientRunKey,
        projectKey: this.projectKey,
        attemptNumber: this.attemptNumber,
        environment: this.environment,
      });
      this.sessionId = res.sessionId;
      this.runAttemptId = res.runAttemptId;
      this.attemptNumber = res.attemptNumber;
      if (res.resumed) {
        this.log(`Testra API: resumed existing attempt ${this.runAttemptId}\n`);
      }
      await this.pushProgress("running");
      this.flushTimer = setInterval(() => void this.pushProgress("running"), 4000);
    } catch (e) {
      this.backendUnavailable = true;
      const msg = e instanceof ApiError ? `${e.message} (${e.status})` : String(e);
      const line = `[testra-api] Testra API unreachable — no data will appear in Testra UI. ${msg} (tried POST ${this.apiBaseUrl}/api/v1/runs/start)\n`;
      this.log(line);
      console.error(line.trim());
    }
  }

  private summary() {
    const passed = this.scenarios.filter((s) => s.status === "passed").length;
    const failed = this.scenarios.filter((s) => s.status === "failed").length;
    const skipped = this.scenarios.filter((s) => s.status === "skipped").length;
    const pending = this.scenarios.filter((s) => s.status === "pending" || s.status === "unknown").length;
    return {
      passed,
      failed,
      skipped,
      pending,
      total: this.scenarios.length,
    };
  }

  private async pushProgress(status: RunStatus): Promise<void> {
    if (!this.sessionId || !this.runAttemptId || this.backendUnavailable) return;
    const patch: Omit<RunProgressPatch, "schemaVersion"> = {
      sessionId: this.sessionId,
      runAttemptId: this.runAttemptId,
      status,
      summary: this.summary(),
      scenarios: [...this.scenarios],
      emittedAt: new Date().toISOString(),
    };
    try {
      await this.client.patchProgress(patch);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      this.log(`Testra API: progress sync failed (will retry on next flush): ${msg}\n`);
    }
  }

  private async onEnvelope(envelope: messages.Envelope): Promise<void> {
    await this.ensureStarted();

    if (envelope.testRunFinished) {
      return;
    }

    if (envelope.gherkinDocument?.uri) {
      this.gherkinByUri.set(envelope.gherkinDocument.uri, envelope.gherkinDocument);
    }

    if (envelope.pickle) {
      this.pickles.set(envelope.pickle.id, envelope.pickle);
    }

    if (envelope.testCase) {
      this.testCases.set(envelope.testCase.id, envelope.testCase);
      this.flushPendingTestCaseStarts(envelope.testCase.id);
    }

    if (envelope.testCaseStarted) {
      this.onTestCaseStartedMessage(envelope.testCaseStarted);
    }

    if (envelope.testStepFinished?.testStepResult && envelope.testStepFinished.testCaseStartedId) {
      const tsf = envelope.testStepFinished;
      const active = this.activeByStartedId.get(tsf.testCaseStartedId);
      if (!active) return;
      const tc = this.testCases.get(active.testCaseId);
      const pickle = this.pickles.get(active.pickleId);
      const testStep = tc?.testSteps.find((s) => s.id === tsf.testStepId);
      const pickleStep = testStep?.pickleStepId
        ? pickle?.steps.find((ps) => ps.id === testStep.pickleStepId)
        : undefined;
      const text = pickleStep?.text ?? "(step)";
      const tr = tsf.testStepResult;
      const dur = tr.duration
        ? Number(tr.duration.seconds) * 1000 + Math.floor(Number(tr.duration.nanos) / 1e6)
        : undefined;
      const errMsg = tr.message ?? tr.exception?.message;
      const stack = tr.exception?.stackTrace;
      const step: StepResult = {
        keyword: "",
        text,
        status: mapStatus(tr.status),
        durationMs: dur,
        errorMessage: errMsg,
        stackTrace: stack,
      };
      active.steps.push(step);
    }

    const attachmentStartedId = envelope.attachment?.testCaseStartedId;
    if (envelope.attachment && attachmentStartedId) {
      const a = envelope.attachment;
      const active = this.activeByStartedId.get(attachmentStartedId);
      if (!active) return;
      const ref: AttachmentRef = {
        id: a.body?.length ? `${attachmentStartedId}-${active.attachments.length}` : randomUUID(),
        filename: a.fileName ?? "attachment",
        mimeType: a.mediaType ?? "application/octet-stream",
      };
      if (a.body && a.contentEncoding === AttachmentContentEncoding.BASE64) {
        ref.dataBase64 = a.body;
      } else if (a.body) {
        ref.dataBase64 = Buffer.from(a.body, "utf8").toString("base64");
      } else {
        this.log(`Testra API: attachment upload skipped (no body): ${ref.filename}\n`);
      }
      active.attachments.push(ref);
    }

    if (envelope.testCaseFinished) {
      const fin = envelope.testCaseFinished;
      const active = this.activeByStartedId.get(fin.testCaseStartedId);
      this.activeByStartedId.delete(fin.testCaseStartedId);
      if (!active) return;

      const pickle = this.pickles.get(active.pickleId);
      if (!pickle) return;

      const uri = pickle.uri ?? "";
      const tags = (pickle.tags ?? []).map((t) => t.name);
      const status = scenarioStatusFromSteps(active.steps);
      const failedStep = active.steps.find((s) => s.status === "failed");

      const finishedAt = new Date();
      const scenario: ScenarioResultPayload = {
        featureUri: uri,
        featureName: this.featureNameForUri(uri),
        scenarioName: pickle.name,
        pickleId: pickle.id,
        tags,
        status,
        durationMs: finishedAt.getTime() - active.startedAt.getTime(),
        steps: active.steps,
        errorMessage: failedStep?.errorMessage ?? failedStep?.stackTrace,
        stackTrace: failedStep?.stackTrace,
        attachments: active.attachments,
        startedAt: active.startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
      };
      this.scenarios.push(scenario);
      await this.pushProgress("running");
    }
  }

  private async finalize(): Promise<void> {
    if (this.finalized) return;
    this.finalized = true;

    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.backendUnavailable || !this.sessionId || !this.runAttemptId) return;

    const hasFailed = this.scenarios.some((s) => s.status === "failed");
    const finalStatus: RunStatus = hasFailed ? "failed" : "completed";

    const deadline = Date.now() + this.flushTimeoutMs;
    while (Date.now() < deadline) {
      try {
        await this.pushProgress(finalStatus);
        await this.client.completeRun({
          sessionId: this.sessionId,
          runAttemptId: this.runAttemptId,
          finalStatus,
          finishedAt: new Date().toISOString(),
        });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    this.log("Testra API: timed out flushing final results to Testra API\n");
  }
}
