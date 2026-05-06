import type {
  DashboardStatsResponse,
  RerunFromAttemptResponse,
  RunAttemptDetail,
  RunAttemptSummary,
  SessionDetailResponse,
} from "@test-reporter/shared-types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "";

export async function fetchStats(projectKey?: string): Promise<DashboardStatsResponse> {
  const q = projectKey ? `?projectKey=${encodeURIComponent(projectKey)}` : "";
  const res = await fetch(`${API_BASE}/api/v1/runs/stats${q}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<DashboardStatsResponse>;
}

export async function fetchActive(projectKey?: string): Promise<RunAttemptSummary[]> {
  const q = projectKey ? `?projectKey=${encodeURIComponent(projectKey)}` : "";
  const res = await fetch(`${API_BASE}/api/v1/runs/active${q}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<RunAttemptSummary[]>;
}

export async function fetchHistory(projectKey?: string, limit = 80): Promise<RunAttemptSummary[]> {
  const params = new URLSearchParams();
  if (projectKey) params.set("projectKey", projectKey);
  params.set("limit", String(limit));
  const res = await fetch(`${API_BASE}/api/v1/runs/history?${params}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<RunAttemptSummary[]>;
}

export async function fetchSession(sessionId: string): Promise<SessionDetailResponse> {
  const res = await fetch(`${API_BASE}/api/v1/runs/session/${encodeURIComponent(sessionId)}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<SessionDetailResponse>;
}

export async function fetchAttempt(runAttemptId: string): Promise<RunAttemptDetail> {
  const res = await fetch(`${API_BASE}/api/v1/runs/attempt/${encodeURIComponent(runAttemptId)}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<RunAttemptDetail>;
}

export async function prepareRerun(sessionId: string) {
  const res = await fetch(
    `${API_BASE}/api/v1/runs/session/${encodeURIComponent(sessionId)}/rerun-failed`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{
    sessionId: string;
    nextAttemptNumber: number;
    failedScenarios: { featureUri: string; scenarioName: string; tags: string[] }[];
    suggestedTagExpression?: string;
  }>;
}

export async function prepareRerunFromAttempt(runAttemptId: string): Promise<RerunFromAttemptResponse> {
  const res = await fetch(
    `${API_BASE}/api/v1/runs/attempt/${encodeURIComponent(runAttemptId)}/prepare-rerun`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<RerunFromAttemptResponse>;
}
