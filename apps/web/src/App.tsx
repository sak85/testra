import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DashboardStatsResponse,
  RerunFromAttemptResponse,
  RunAttemptDetail,
  RunAttemptSummary,
  SessionDetailResponse,
} from "@test-reporter/shared-types";
import {
  fetchActive,
  fetchAttempt,
  fetchHistory,
  fetchSession,
  fetchStats,
  prepareRerun,
  prepareRerunFromAttempt,
} from "./api";
import { useLiveSession } from "./useLiveSession";

function statusBadge(status: string) {
  if (status === "running" || status === "queued") return "badge run";
  if (status === "failed") return "badge fail";
  if (status === "completed") return "badge pass";
  return "badge run";
}

function formatApiError(e: unknown): string {
  const raw = String(e);
  if (e instanceof TypeError && raw.includes("fetch")) {
    return [
      "Cannot reach Testra API (is pnpm dev:api running on port 3000?).",
      `Technical detail: ${raw}`,
    ].join("\n");
  }
  return raw;
}

function shortId(id: string, len = 10): string {
  if (id.length <= len) return id;
  return `${id.slice(0, len)}…`;
}

const AUTO_REFRESH_MS = 5000;

const HISTORY_PAGE_SIZE_OPTIONS = [5, 10, 15, 20, 30, 50] as const;

function historyFetchLimitForPageSize(pageSize: number): number {
  return Math.min(500, Math.max(100, pageSize * 40));
}

export function App() {
  const [projectKey, setProjectKey] = useState("");
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [active, setActive] = useState<RunAttemptSummary[]>([]);
  const [history, setHistory] = useState<RunAttemptSummary[]>([]);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [sessionDetail, setSessionDetail] = useState<SessionDetailResponse | null>(null);
  const [viewingAttemptId, setViewingAttemptId] = useState<string | null>(null);
  const [attemptDetail, setAttemptDetail] = useState<RunAttemptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rerunFailedInfo, setRerunFailedInfo] = useState<string | null>(null);
  const [rerunFromAttempt, setRerunFromAttempt] = useState<RerunFromAttemptResponse | null>(null);
  const [resultsJustLoaded, setResultsJustLoaded] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [historyPageSize, setHistoryPageSize] = useState(5);
  const [historyPage, setHistoryPage] = useState(0);
  const sessionPanelRef = useRef<HTMLElement>(null);

  const live = useLiveSession(
    selectedSession && sessionDetail?.latestAttempt?.status === "running" ? selectedSession : null,
  );

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const pk = projectKey.trim() || undefined;
      const hLimit = historyFetchLimitForPageSize(historyPageSize);
      const [st, a, h] = await Promise.all([
        fetchStats(pk),
        fetchActive(pk),
        fetchHistory(pk, hLimit),
      ]);
      setStats(st);
      setActive(a);
      setHistory(h);
    } catch (e) {
      setError(formatApiError(e));
    }
  }, [projectKey, historyPageSize]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const id = window.setInterval(() => void refresh(), AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh, autoRefreshEnabled]);

  const historyTotalPages = history.length === 0 ? 1 : Math.ceil(history.length / historyPageSize);
  const historyPageClamped = Math.min(historyPage, Math.max(0, historyTotalPages - 1));
  const historyPageItems = history.slice(
    historyPageClamped * historyPageSize,
    historyPageClamped * historyPageSize + historyPageSize,
  );

  useEffect(() => {
    const tp = history.length === 0 ? 1 : Math.ceil(history.length / historyPageSize);
    setHistoryPage((p) => Math.min(p, Math.max(0, tp - 1)));
  }, [history.length, historyPageSize]);

  useEffect(() => {
    if (!selectedSession) {
      setSessionDetail(null);
      setAttemptDetail(null);
      setViewingAttemptId(null);
      setRerunFromAttempt(null);
      setRerunFailedInfo(null);
      return;
    }
    setSessionDetail(null);
    void (async () => {
      try {
        const s = await fetchSession(selectedSession);
        setSessionDetail(s);
        const latestId = s.latestAttempt?.runAttemptId ?? null;
        setViewingAttemptId(latestId);
        if (!latestId) setAttemptDetail(null);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [selectedSession]);

  useEffect(() => {
    if (!viewingAttemptId) {
      if (!selectedSession) setAttemptDetail(null);
      return;
    }
    void (async () => {
      try {
        setAttemptDetail(await fetchAttempt(viewingAttemptId));
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [viewingAttemptId, selectedSession]);

  useEffect(() => {
    if (!sessionDetail || sessionDetail.sessionId !== selectedSession) return;
    sessionPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setResultsJustLoaded(true);
    const t = window.setTimeout(() => setResultsJustLoaded(false), 3200);
    return () => window.clearTimeout(t);
  }, [sessionDetail, selectedSession]);

  useEffect(() => {
    if (!sessionDetail?.latestAttempt || !live) return;
    const payload = live as { runAttemptId?: string; scenarios?: unknown[] };
    if (payload.runAttemptId === sessionDetail.latestAttempt.runAttemptId && payload.scenarios) {
      void (async () => {
        try {
          const id = viewingAttemptId ?? sessionDetail.latestAttempt!.runAttemptId;
          setAttemptDetail(await fetchAttempt(id));
        } catch {
          /* ignore */
        }
      })();
    }
  }, [live, sessionDetail, viewingAttemptId]);

  const latestFailed =
    sessionDetail?.attempts?.[sessionDetail.attempts.length - 1]?.summary?.failed ?? 0;

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setError("Could not copy to clipboard.");
    }
  };

  return (
    <div className="layout">
      <header className="app-header">
        <div className="app-header-top">
          <div className="app-header-brand">
            <img
              className="app-logo"
              src="/testra-logo.svg"
              width={48}
              height={48}
              alt=""
            />
            <div className="app-header-text">
              <div className="app-header-title-row">
                <h1>Testra</h1>
                <span className="product-pill" title="Testra UI">
                  UI
                </span>
              </div>
              <p>
                <strong className="product-name-inline">Testra UI</strong> — Cucumber runs by project, live progress,
                and scenario-level history (backed by <strong className="product-name-inline">Testra API</strong>).
              </p>
            </div>
          </div>
          <div className="app-header-actions">
            <button
              type="button"
              className={`btn-auto-refresh ${autoRefreshEnabled ? "btn-auto-refresh--on" : "btn-auto-refresh--off"}`}
              onClick={() => {
                setAutoRefreshEnabled((prev) => {
                  const next = !prev;
                  if (next) void refresh();
                  return next;
                });
              }}
              aria-pressed={autoRefreshEnabled}
              title={
                autoRefreshEnabled
                  ? "Auto refresh is on (every 5s). Click to pause API polling."
                  : "Auto refresh is off. Click to resume polling every 5s."
              }
            >
              <span className="btn-auto-refresh__indicator" aria-hidden />
              <span className="btn-auto-refresh__label">
                Auto refresh {autoRefreshEnabled ? "on" : "off"}
              </span>
              <span className="btn-auto-refresh__interval">5s</span>
            </button>
          </div>
        </div>
      </header>

      {stats && (
        <div className="stats-grid">
          <div className="stat-card stat-neutral">
            <div className="label">Total runs</div>
            <div className="value">{stats.totalRunAttempts}</div>
            <div className="muted" style={{ marginTop: "0.25rem", fontSize: "0.75rem" }}>
              execution attempts
            </div>
          </div>
          <div className="stat-card stat-neutral">
            <div className="label">Sessions</div>
            <div className="value">{stats.totalSessions}</div>
            <div className="muted" style={{ marginTop: "0.25rem", fontSize: "0.75rem" }}>
              unique test runs
            </div>
          </div>
          <div className="stat-card stat-yellow">
            <div className="label">Scenarios recorded</div>
            <div className="value">{stats.totalScenarioRuns}</div>
            <div className="muted" style={{ marginTop: "0.25rem", fontSize: "0.75rem" }}>
              rows across attempts
            </div>
          </div>
          <div className="stat-card stat-green">
            <div className="label">Passed</div>
            <div className="value">{stats.totalPassed}</div>
          </div>
          <div className="stat-card stat-red">
            <div className="label">Failed</div>
            <div className="value">{stats.totalFailed}</div>
          </div>
          <div className="stat-card stat-yellow">
            <div className="label">Skipped</div>
            <div className="value">{stats.totalSkipped}</div>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: "1rem" }}>
        <label className="muted" htmlFor="pk">
          Filter by project key (matches automation project name)
        </label>
        <div className="toolbar">
          <input
            id="pk"
            className="input"
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
            placeholder="e.g. cucumber-sample"
          />
          <button type="button" className="btn" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <section className="card active-runs-compact">
        <div className="active-runs-heading">
          <h2>Active runs</h2>
          <p className="muted active-runs-hint">In-flight attempts — usually one or two.</p>
        </div>
        {active.length === 0 && <p className="muted active-runs-empty">No active runs.</p>}
        <ul className="active-runs-row">
          {active.map((r) => (
            <li
              key={r.runAttemptId}
              className={`run-list-item run-list-item--compact ${selectedSession === r.sessionId ? "selected" : ""}`}
            >
              <button
                type="button"
                className="project-title"
                onClick={() => setSelectedSession(r.sessionId)}
              >
                {r.projectKey}
              </button>
              <div className="session-hint mono">Session {shortId(r.sessionId, 12)}</div>
              <div className="active-run-meta">
                <span className={statusBadge(r.status)}>{r.status}</span>
                <span className="muted">attempt {r.attemptNumber}</span>
              </div>
              <div className="muted mono active-run-summary">
                pass {r.summary.passed} · fail {r.summary.failed} · skip {r.summary.skipped}
              </div>
              <div className="exec-id exec-id--compact">
                <span className="mono">{r.runAttemptId}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card history-panel" style={{ marginTop: "1rem" }}>
        <div className="history-panel-toolbar">
          <h2>Recent history</h2>
          <div className="history-panel-controls">
            <label className="history-per-page" htmlFor="history-page-size">
              <span className="muted">Rows per page</span>
              <select
                id="history-page-size"
                className="select history-page-size-select"
                value={historyPageSize}
                onChange={(e) => {
                  setHistoryPageSize(Number(e.target.value));
                  setHistoryPage(0);
                }}
              >
                {HISTORY_PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {history.length > 0 && (
              <div className="history-pagination" role="navigation" aria-label="History pages">
                <button
                  type="button"
                  className="btn btn-pagination"
                  disabled={historyPageClamped <= 0}
                  onClick={() =>
                    setHistoryPage((p) => {
                      const cur = Math.min(p, historyTotalPages - 1);
                      return Math.max(0, cur - 1);
                    })
                  }
                >
                  Previous
                </button>
                <span className="muted history-page-indicator">
                  Page {historyPageClamped + 1} of {historyTotalPages}
                  <span className="history-count-muted"> ({history.length} loaded)</span>
                </span>
                <button
                  type="button"
                  className="btn btn-pagination"
                  disabled={historyPageClamped >= historyTotalPages - 1}
                  onClick={() =>
                    setHistoryPage((p) => {
                      const cur = Math.min(p, historyTotalPages - 1);
                      return Math.min(historyTotalPages - 1, cur + 1);
                    })
                  }
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
        {history.length === 0 && <p className="muted">No history yet.</p>}
        <ul className="history-list">
          {historyPageItems.map((r) => (
            <li
              key={r.runAttemptId}
              className={`run-list-item history-list-item ${selectedSession === r.sessionId ? "selected" : ""}`}
            >
              <div className="history-row-grid">
                <div className="history-cell history-cell--project">
                  <button
                    type="button"
                    className="project-title history-project-btn"
                    onClick={() => setSelectedSession(r.sessionId)}
                  >
                    {r.projectKey}
                  </button>
                  <div className="session-hint mono history-session-hint">Session {shortId(r.sessionId, 12)}</div>
                </div>
                <div className="history-cell history-cell--status">
                  <span className={statusBadge(r.status)}>{r.status}</span>
                  <span className="muted history-attempt">attempt {r.attemptNumber}</span>
                </div>
                <div className="history-cell history-cell--time muted">{new Date(r.startedAt).toLocaleString()}</div>
                <div className="history-cell history-cell--scenarios mono muted">
                  <span className="history-scen-label">Scenarios</span> {r.summary.total}
                  <span className="history-scen-split" aria-hidden>
                    {" "}
                    ·{" "}
                  </span>
                  <span className="history-scen-pfs">
                    pass {r.summary.passed} · fail {r.summary.failed}
                  </span>
                </div>
                <div className="history-cell history-cell--exec mono exec-id history-exec-id" title={r.runAttemptId}>
                  {shortId(r.runAttemptId, 14)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {sessionDetail && (
        <section
          ref={sessionPanelRef}
          id="session-results"
          className={`card session-results-panel ${resultsJustLoaded ? "session-results-pulse" : ""}`}
          style={{ marginTop: "1rem" }}
          aria-live="polite"
        >
          {resultsJustLoaded && (
            <div className="results-loaded-banner" role="status">
              <span className="results-loaded-icon" aria-hidden>
                ↓
              </span>
              <div>
                <strong>Execution results loaded</strong>
                <div className="results-loaded-hint">
                  Feature and scenario results are in this panel — scroll down if you do not see the table yet.
                </div>
              </div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
            <div>
              <h2 style={{ marginTop: 0 }}>{sessionDetail.projectKey}</h2>
              <p className="mono muted" style={{ margin: 0 }}>
                Session {sessionDetail.sessionId}
              </p>
              <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                Failures on latest attempt: {latestFailed}
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  void (async () => {
                    try {
                      const r = await prepareRerun(sessionDetail.sessionId);
                      setRerunFailedInfo(
                        `Next attempt ${r.nextAttemptNumber}. Failed scenarios: ${r.failedScenarios.length}. Tags: ${r.suggestedTagExpression ?? "—"}`,
                      );
                      setRerunFromAttempt(null);
                    } catch (e) {
                      setRerunFailedInfo(String(e));
                    }
                  })();
                }}
              >
                Rerun hints (failed only, latest)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (!viewingAttemptId) return;
                  void (async () => {
                    try {
                      const r = await prepareRerunFromAttempt(viewingAttemptId);
                      setRerunFromAttempt(r);
                      setRerunFailedInfo(null);
                    } catch (e) {
                      setRerunFromAttempt(null);
                      setRerunFailedInfo(String(e));
                    }
                  })();
                }}
                disabled={!viewingAttemptId}
              >
                Rerun command (this execution)
              </button>
            </div>
          </div>

          {rerunFailedInfo && (
            <p className="muted" style={{ marginTop: "0.75rem" }}>
              {rerunFailedInfo}
            </p>
          )}

          {rerunFromAttempt && (
            <div className="rerun-panel">
              <h4>Rerun linked to execution {shortId(rerunFromAttempt.baseRunAttemptId, 8)}</h4>
              <p className="muted" style={{ margin: "0 0 0.5rem", fontSize: "0.85rem" }}>
                Next data is stored as attempt {rerunFromAttempt.nextAttemptNumber} on the same session
                (dashboard timeline updates; previous attempts stay in history).
              </p>
              <label className="muted" style={{ fontSize: "0.75rem" }}>
                One line
              </label>
              <textarea
                className="copy-block"
                readOnly
                value={rerunFromAttempt.envSnippet}
                rows={2}
              />
              <div className="copy-row">
                <button type="button" className="btn btn-ghost" onClick={() => copyText(rerunFromAttempt.envSnippet)}>
                  Copy one-liner
                </button>
              </div>
              <label className="muted" style={{ fontSize: "0.75rem", display: "block", marginTop: "0.75rem" }}>
                Shell exports + Cucumber
              </label>
              <textarea className="copy-block" readOnly value={rerunFromAttempt.shellBlock} rows={8} />
              <div className="copy-row">
                <button type="button" className="btn btn-ghost" onClick={() => copyText(rerunFromAttempt.shellBlock)}>
                  Copy block
                </button>
              </div>
            </div>
          )}

          <h3 className="muted" style={{ marginTop: "1.25rem" }}>
            Attempts — click to view feature &amp; scenario results
          </h3>
          <div className="timeline">
            {sessionDetail.attempts.map((a) => (
              <div
                key={a.runAttemptId}
                className={`timeline-item ${viewingAttemptId === a.runAttemptId ? "selected" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => setViewingAttemptId(a.runAttemptId)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setViewingAttemptId(a.runAttemptId);
                  }
                }}
              >
                <div>
                  <span className={statusBadge(a.status)}>attempt {a.attemptNumber}</span>{" "}
                  <span className="muted">{a.status}</span>
                  <span className="exec-id mono" style={{ marginLeft: "0.5rem" }}>
                    id {shortId(a.runAttemptId, 8)}
                  </span>
                </div>
                <div className="mono muted" style={{ fontSize: "0.8rem" }}>
                  {new Date(a.startedAt).toLocaleString()}
                  {a.finishedAt ? ` → ${new Date(a.finishedAt).toLocaleString()}` : ""}
                </div>
                <div className="muted" style={{ fontSize: "0.85rem" }}>
                  scenarios {a.summary.total}: pass {a.summary.passed} · fail {a.summary.failed} · skip{" "}
                  {a.summary.skipped}
                </div>
              </div>
            ))}
          </div>

          <h3 className="muted" style={{ marginTop: "1rem" }}>
            Feature &amp; scenario results
            {attemptDetail && (
              <span className="muted" style={{ fontWeight: 400 }}>
                {" "}
                (attempt {attemptDetail.attemptNumber})
              </span>
            )}
          </h3>
          <ScenarioTable attempt={attemptDetail} />
        </section>
      )}

      {live && (
        <section className="card" style={{ marginTop: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>Live event (Testra UI)</h3>
          <pre className="mono" style={{ whiteSpace: "pre-wrap", margin: 0, fontSize: "0.75rem" }}>
            {JSON.stringify(live, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}

function rowClass(status: string): string {
  if (status === "passed") return "row-pass";
  if (status === "failed") return "row-fail";
  if (status === "skipped") return "row-skip";
  return "row-other";
}

function ScenarioTable({ attempt }: { attempt: RunAttemptDetail | null }) {
  if (!attempt) return <p className="muted">Select an attempt above or wait for data…</p>;

  const failed = attempt.scenarios.filter((s) => s.status === "failed");

  return (
    <div className="grid" style={{ gap: "1rem" }}>
      {failed.length > 0 && (
        <div
          style={{
            padding: "1rem",
            borderRadius: 12,
            border: "1px solid var(--red-mid)",
            background: "var(--red-soft)",
          }}
        >
          <strong style={{ color: "var(--red-text)" }}>Failed ({failed.length})</strong>
          <ul style={{ paddingLeft: "1.1rem", margin: "0.5rem 0 0" }}>
            {failed.map((s) => (
              <li key={`${s.featureUri}-${s.scenarioName}`} style={{ marginBottom: "0.5rem" }}>
                <div className="feature-cell">{s.featureName}</div>
                <div className="scenario-cell">{s.scenarioName}</div>
                {s.errorMessage && (
                  <pre className="mono muted" style={{ whiteSpace: "pre-wrap", fontSize: "0.72rem" }}>
                    {s.errorMessage}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <strong>All scenarios</strong>
        <table className="scenario-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>Feature</th>
              <th>Scenario</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {attempt.scenarios.map((s) => (
              <tr key={`${s.pickleId ?? s.scenarioName}-${s.featureUri}`} className={rowClass(s.status)}>
                <td>
                  <span
                    className={`badge ${
                      s.status === "failed" ? "fail" : s.status === "passed" ? "pass" : "skip"
                    }`}
                  >
                    {s.status}
                  </span>
                </td>
                <td className="feature-cell">{s.featureName}</td>
                <td className="scenario-cell">{s.scenarioName}</td>
                <td className="muted">{s.durationMs != null ? `${s.durationMs} ms` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
