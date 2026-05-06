import type {
  CompleteRunRequest,
  DashboardStatsResponse,
  RerunFailedResponse,
  RerunFromAttemptResponse,
  RunAttemptDetail,
  RunAttemptSummary,
  RunProgressPatch,
  SessionDetailResponse,
  StartRunRequest,
  StartRunResponse,
} from "@test-reporter/shared-types";

/**
 * Persistence port for test runs. Swap Mongo implementation for DocumentDB / DynamoDB later.
 */
export abstract class RunRepository {
  abstract startRun(req: StartRunRequest): Promise<StartRunResponse>;
  abstract applyProgress(patch: RunProgressPatch): Promise<void>;
  abstract completeRun(req: CompleteRunRequest): Promise<void>;
  abstract listActive(projectKey?: string): Promise<RunAttemptSummary[]>;
  abstract listHistory(projectKey?: string, limit?: number): Promise<RunAttemptSummary[]>;
  abstract getSession(sessionId: string): Promise<SessionDetailResponse | null>;
  abstract getAttempt(runAttemptId: string): Promise<RunAttemptDetail | null>;
  abstract prepareRerunFailed(sessionId: string): Promise<RerunFailedResponse | null>;
  abstract prepareRerunFromAttempt(runAttemptId: string): Promise<RerunFromAttemptResponse | null>;
  abstract aggregateStats(projectKey?: string): Promise<DashboardStatsResponse>;
}

export const RUN_REPOSITORY = Symbol("RUN_REPOSITORY");
