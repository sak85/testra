import { Inject, Injectable } from "@nestjs/common";
import type {
  CompleteRunRequest,
  RunProgressPatch,
  StartRunRequest,
} from "@test-reporter/shared-types";
import { RUN_REPOSITORY, RunRepository } from "../database/run.repository";
import { RunsGateway } from "../realtime/runs.gateway";

@Injectable()
export class RunsService {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    private readonly gateway: RunsGateway,
  ) {}

  startRun(req: StartRunRequest) {
    return this.runs.startRun(req);
  }

  async applyProgress(patch: RunProgressPatch) {
    await this.runs.applyProgress(patch);
    this.gateway.emitSessionProgress(patch.sessionId, patch);
  }

  async completeRun(req: CompleteRunRequest) {
    await this.runs.completeRun(req);
    this.gateway.emitSessionProgress(req.sessionId, { type: "complete", ...req });
  }

  listActive(projectKey?: string) {
    return this.runs.listActive(projectKey);
  }

  listHistory(projectKey?: string, limit?: number) {
    return this.runs.listHistory(projectKey, limit);
  }

  getSession(sessionId: string) {
    return this.runs.getSession(sessionId);
  }

  getAttempt(runAttemptId: string) {
    return this.runs.getAttempt(runAttemptId);
  }

  prepareRerun(sessionId: string) {
    return this.runs.prepareRerunFailed(sessionId);
  }

  prepareRerunFromAttempt(runAttemptId: string) {
    return this.runs.prepareRerunFromAttempt(runAttemptId);
  }

  stats(projectKey?: string) {
    return this.runs.aggregateStats(projectKey);
  }
}
