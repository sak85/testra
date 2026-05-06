import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import type {
  CompleteRunRequest,
  RunProgressPatch,
  StartRunRequest,
} from "@test-reporter/shared-types";
import { RunsService } from "./runs.service";

@Controller("runs")
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Post("start")
  start(@Body() body: StartRunRequest) {
    return this.runs.startRun(body);
  }

  @Patch("progress")
  async progress(@Body() body: RunProgressPatch) {
    await this.runs.applyProgress(body);
    return { ok: true };
  }

  @Post("complete")
  async complete(@Body() body: CompleteRunRequest) {
    await this.runs.completeRun(body);
    return { ok: true };
  }

  @Get("active")
  active(@Query("projectKey") projectKey?: string) {
    return this.runs.listActive(projectKey);
  }

  @Get("history")
  history(@Query("projectKey") projectKey?: string, @Query("limit") limit?: string) {
    return this.runs.listHistory(projectKey, limit ? Number(limit) : undefined);
  }

  @Get("stats")
  stats(@Query("projectKey") projectKey?: string) {
    return this.runs.stats(projectKey);
  }

  @Get("session/:sessionId")
  async session(@Param("sessionId") sessionId: string) {
    const s = await this.runs.getSession(sessionId);
    if (!s) throw new NotFoundException("session not found");
    return s;
  }

  @Get("attempt/:runAttemptId")
  async attempt(@Param("runAttemptId") runAttemptId: string) {
    const a = await this.runs.getAttempt(runAttemptId);
    if (!a) throw new NotFoundException("attempt not found");
    return a;
  }

  @Post("session/:sessionId/rerun-failed")
  async rerun(@Param("sessionId") sessionId: string) {
    const r = await this.runs.prepareRerun(sessionId);
    if (!r) throw new NotFoundException("session not found");
    return r;
  }

  @Post("attempt/:runAttemptId/prepare-rerun")
  async prepareRerunFromAttempt(@Param("runAttemptId") runAttemptId: string) {
    const r = await this.runs.prepareRerunFromAttempt(runAttemptId);
    if (!r) throw new NotFoundException("run attempt not found");
    return r;
  }
}
