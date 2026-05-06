import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { randomUUID } from "crypto";
import type {
  CompleteRunRequest,
  DashboardStatsResponse,
  RerunFailedResponse,
  RerunFromAttemptResponse,
  RunAttemptDetail,
  RunAttemptSummary,
  RunProgressPatch,
  ScenarioResultPayload,
  SessionDetailResponse,
  StartRunRequest,
  StartRunResponse,
} from "@test-reporter/shared-types";
import { RunRepository } from "./run.repository";
import { RunAttempt, type RunAttemptDocument } from "./schemas/run-attempt.schema";

function toSummary(doc: RunAttemptDocument): RunAttemptSummary {
  return {
    runAttemptId: String(doc._id),
    sessionId: doc.sessionId,
    attemptNumber: doc.attemptNumber,
    projectKey: doc.projectKey,
    status: doc.status as RunAttemptSummary["status"],
    startedAt: doc.startedAt?.toISOString?.() ?? new Date().toISOString(),
    finishedAt: doc.finishedAt?.toISOString?.(),
    environment: doc.environment as RunAttemptSummary["environment"],
    summary: doc.summary ?? { passed: 0, failed: 0, skipped: 0, pending: 0, total: 0 },
  };
}

function toDetail(doc: RunAttemptDocument): RunAttemptDetail {
  return {
    ...toSummary(doc),
    scenarios: (doc.scenarios ?? []) as unknown as ScenarioResultPayload[],
  };
}

@Injectable()
export class MongoRunRepository extends RunRepository {
  constructor(@InjectModel(RunAttempt.name) private readonly model: Model<RunAttempt>) {
    super();
  }

  async startRun(req: StartRunRequest): Promise<StartRunResponse> {
    const sessionId = req.sessionId ?? randomUUID();
    const attemptNumber =
      req.attemptNumber ??
      (await this.model.countDocuments({ sessionId, projectKey: req.projectKey })) + 1;

    const existing = await this.model.findOne({
      sessionId,
      attemptNumber,
      projectKey: req.projectKey,
    });
    if (existing) {
      return {
        sessionId: existing.sessionId,
        runAttemptId: String(existing._id),
        attemptNumber: existing.attemptNumber,
        resumed: true,
      };
    }

    if (req.clientRunKey) {
      const byKey = await this.model.findOne({ clientRunKey: req.clientRunKey });
      if (byKey) {
        return {
          sessionId: byKey.sessionId,
          runAttemptId: String(byKey._id),
          attemptNumber: byKey.attemptNumber,
          resumed: true,
        };
      }
    }

    try {
      const created = await this.model.create({
        sessionId,
        attemptNumber,
        projectKey: req.projectKey,
        clientRunKey: req.clientRunKey,
        status: "running",
        environment: (req.environment ?? {}) as Record<string, unknown>,
        scenarios: [],
        startedAt: new Date(),
      });
      return {
        sessionId: created.sessionId,
        runAttemptId: String(created._id),
        attemptNumber: created.attemptNumber,
        resumed: false,
      };
    } catch (e: unknown) {
      const code = (e as { code?: number })?.code;
      if (code === 11000) {
        throw new ConflictException({
          message: "Duplicate run id / clientRunKey",
          sessionId,
          attemptNumber,
        });
      }
      throw e;
    }
  }

  async applyProgress(patch: RunProgressPatch): Promise<void> {
    const doc = await this.model.findById(patch.runAttemptId);
    if (!doc) throw new NotFoundException("runAttempt not found");

    doc.status = patch.status;
    if (patch.summary) doc.summary = patch.summary;

    if (patch.scenarios?.length) {
      const byPickle = new Map<string, ScenarioResultPayload>();
      for (const s of patch.scenarios) {
        const key = s.pickleId ?? `${s.featureUri}::${s.scenarioName}`;
        byPickle.set(key, s);
      }
      const merged: ScenarioResultPayload[] = [...byPickle.values()];
      doc.scenarios = merged as unknown as RunAttempt["scenarios"];
      doc.markModified("scenarios");
    }

    if (patch.scenarioUpdates?.length) {
      for (const u of patch.scenarioUpdates) {
        const key = u.pickleId ?? `${u.featureUri ?? ""}::${u.scenarioName ?? ""}`;
        const idx = doc.scenarios.findIndex(
          (s) =>
            (u.pickleId && s.pickleId === u.pickleId) ||
            `${s.featureUri}::${s.scenarioName}` === key,
        );
        if (idx >= 0) {
          Object.assign(doc.scenarios[idx], u);
        }
      }
    }

    await doc.save();
  }

  async completeRun(req: CompleteRunRequest): Promise<void> {
    const doc = await this.model.findById(req.runAttemptId);
    if (!doc) throw new NotFoundException("runAttempt not found");
    doc.status = req.finalStatus;
    doc.finishedAt = new Date(req.finishedAt);
    await doc.save();
  }

  async listActive(projectKey?: string): Promise<RunAttemptSummary[]> {
    const q = projectKey ? { projectKey, status: "running" } : { status: "running" };
    const rows = await this.model.find(q).sort({ startedAt: -1 }).limit(50).exec();
    return rows.map(toSummary);
  }

  async listHistory(projectKey?: string, limit = 50): Promise<RunAttemptSummary[]> {
    const q = projectKey ? { projectKey } : {};
    const rows = await this.model.find(q).sort({ startedAt: -1 }).limit(limit).exec();
    return rows.map(toSummary);
  }

  async getAttempt(runAttemptId: string): Promise<RunAttemptDetail | null> {
    const doc = await this.model.findById(runAttemptId).exec();
    if (!doc) return null;
    return toDetail(doc);
  }

  async getSession(sessionId: string): Promise<SessionDetailResponse | null> {
    const rows = await this.model.find({ sessionId }).sort({ attemptNumber: 1 }).exec();
    if (!rows.length) return null;
    const attempts = rows.map(toSummary);
    return {
      sessionId,
      projectKey: rows[0].projectKey,
      attempts,
      latestAttempt: attempts[attempts.length - 1] ?? null,
    };
  }

  async prepareRerunFromAttempt(runAttemptId: string): Promise<RerunFromAttemptResponse | null> {
    const doc = await this.model.findById(runAttemptId).exec();
    if (!doc) return null;
    const maxRow = await this.model
      .findOne({ sessionId: doc.sessionId })
      .sort({ attemptNumber: -1 })
      .exec();
    const nextAttemptNumber = (maxRow?.attemptNumber ?? 0) + 1;
    const envSnippet = `TEST_REPORTER_SESSION_ID=${doc.sessionId} TEST_REPORTER_ATTEMPT_NUMBER=${nextAttemptNumber} TEST_REPORTER_PROJECT_KEY=${doc.projectKey}`;
    const shellBlock = [
      `export TEST_REPORTER_SESSION_ID="${doc.sessionId}"`,
      `export TEST_REPORTER_ATTEMPT_NUMBER="${nextAttemptNumber}"`,
      `export TEST_REPORTER_PROJECT_KEY="${doc.projectKey}"`,
      "",
      "# Then run your Cucumber command, e.g.:",
      "cucumber-js --config cucumber.mjs",
    ].join("\n");
    return {
      baseRunAttemptId: String(doc._id),
      sessionId: doc.sessionId,
      projectKey: doc.projectKey,
      nextAttemptNumber,
      envSnippet,
      shellBlock,
    };
  }

  async aggregateStats(projectKey?: string): Promise<DashboardStatsResponse> {
    const match = projectKey ? { projectKey } : {};
    const [totalRunAttempts, sessionIds, sums] = await Promise.all([
      this.model.countDocuments(match),
      this.model.distinct("sessionId", match),
      this.model
        .aggregate<{
          totalScenarioRuns: number;
          totalPassed: number;
          totalFailed: number;
          totalSkipped: number;
          totalPending: number;
        }>([
          { $match: match },
          {
            $group: {
              _id: null,
              totalScenarioRuns: { $sum: { $ifNull: ["$summary.total", 0] } },
              totalPassed: { $sum: { $ifNull: ["$summary.passed", 0] } },
              totalFailed: { $sum: { $ifNull: ["$summary.failed", 0] } },
              totalSkipped: { $sum: { $ifNull: ["$summary.skipped", 0] } },
              totalPending: { $sum: { $ifNull: ["$summary.pending", 0] } },
            },
          },
        ])
        .exec(),
    ]);
    const s = sums[0];
    return {
      totalRunAttempts,
      totalSessions: sessionIds.length,
      totalScenarioRuns: s?.totalScenarioRuns ?? 0,
      totalPassed: s?.totalPassed ?? 0,
      totalFailed: s?.totalFailed ?? 0,
      totalSkipped: s?.totalSkipped ?? 0,
      totalPending: s?.totalPending ?? 0,
    };
  }

  async prepareRerunFailed(sessionId: string): Promise<RerunFailedResponse | null> {
    const rows = await this.model.find({ sessionId }).sort({ attemptNumber: -1 }).exec();
    if (!rows.length) return null;
    const latest = rows[0];
    const failed = (latest.scenarios ?? []).filter((s) => s.status === "failed");
    const nextAttemptNumber = latest.attemptNumber + 1;
    const tags = new Set<string>();
    for (const s of failed) for (const t of s.tags ?? []) tags.add(t);
    const tagExpr = tags.size ? Array.from(tags).join(" and ") : undefined;
    return {
      sessionId,
      nextAttemptNumber,
      failedScenarios: failed.map((s) => ({
        featureUri: s.featureUri,
        scenarioName: s.scenarioName,
        pickleId: s.pickleId,
        tags: s.tags ?? [],
      })),
      suggestedTagExpression: tagExpr,
    };
  }
}
