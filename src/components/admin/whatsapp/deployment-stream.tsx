"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Loader2, MinusCircle, RefreshCw, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { formatDateTime } from "@/lib/format";

/** The public repository of this website. next.config.ts allows the browser to read this address. */
const REPOSITORY = "https://api.github.com/repos/coimbatorestartupcommunity-hub/csc-circle";
const CHECKS_NAME = "Verify CSC Circle";
const SHOWN = 8;
const MINUTE = 60_000;
/** GitHub answers 60 requests an hour without a sign-in, so finished results are remembered in this browser. */
const MEMORY_KEY = "csc-finished-deployments";

type Progress = "passed" | "failed" | "running" | "none";
interface Change { sha: string; title: string; at: string; url: string; checks: Progress; deployment: Progress }
interface View { changes: Change[]; readAt: number }

type CommitJson = { sha: string; html_url: string; commit: { message: string; committer: { date: string } | null } };
type RunsJson = { workflow_runs?: { name: string; head_sha: string; status: string; conclusion: string | null }[] };
type StatusJson = { statuses?: { context: string; state: string }[] };

class LimitReached extends Error {
  constructor(readonly until: number) {
    super("limit");
  }
}

async function read<T>(path: string): Promise<T> {
  const response = await fetch(`${REPOSITORY}/${path}`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (response.status === 403 || response.status === 429) {
    const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
    throw new LimitReached(reset > Date.now() ? reset : Date.now() + 15 * MINUTE);
  }
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

function finishedDeployments(): Record<string, Progress> {
  try {
    return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "{}") as Record<string, Progress>;
  } catch {
    return {};
  }
}

async function readChanges(): Promise<Change[]> {
  const [commits, runs] = await Promise.all([
    read<CommitJson[]>(`commits?sha=main&per_page=${SHOWN}`),
    read<RunsJson>("actions/runs?branch=main&per_page=20"),
  ]);
  const known = finishedDeployments();
  const deployments = await Promise.all(
    commits.map(async ({ sha }, index): Promise<Progress> => {
      if (known[sha]) return known[sha];
      const { statuses = [] } = await read<StatusJson>(`commits/${sha}/status`);
      const state = statuses.find((s) => s.context === "Vercel")?.state;
      if (state === "success") return "passed";
      if (state === "failure" || state === "error") return "failed";
      if (state === "pending") return "running";
      // Vercel builds only the last of several changes that are uploaded together.
      return index === 0 ? "running" : "none";
    }),
  );
  try {
    const finished = commits.flatMap(({ sha }, i) => (deployments[i] === "running" ? [] : [[sha, deployments[i]] as const]));
    localStorage.setItem(MEMORY_KEY, JSON.stringify(Object.fromEntries(finished)));
  } catch {
    // Private windows may refuse to store anything. The list still works.
  }
  return commits.map((c, i) => {
    const run = runs.workflow_runs?.find((r) => r.name === CHECKS_NAME && r.head_sha === c.sha);
    return {
      sha: c.sha,
      title: c.commit.message.split("\n")[0],
      at: c.commit.committer?.date ?? "",
      url: c.html_url,
      checks: !run ? "none" : run.status !== "completed" ? "running" : run.conclusion === "success" ? "passed" : run.conclusion === "failure" || run.conclusion === "timed_out" ? "failed" : "none",
      deployment: deployments[i],
    };
  });
}

const LOOK = {
  passed: { icon: CircleCheck, color: "text-emerald-700 dark:text-emerald-400" },
  failed: { icon: CircleAlert, color: "text-red-700 dark:text-red-400" },
  running: { icon: Loader2, color: "text-amber-700 dark:text-amber-400" },
  none: { icon: MinusCircle, color: "text-zinc-500" },
} as const;

function State({ state, text }: { state: Progress; text: string }) {
  const { icon: Icon, color } = LOOK[state];
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", color)}>
      <Icon aria-hidden="true" className={cn("size-3.5", state === "running" && "animate-spin")} /> {text}
    </span>
  );
}

/** The newest changes of the website: GitHub's automatic checks, Vercel's deployment, and the version that is live now. */
export function DeploymentStream({ live, className }: { live: { sha: string; title: string } | null; className?: string }) {
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** No request before this moment. */
  const nextAt = useRef(0);

  const load = useCallback(async () => {
    try {
      const changes = await readChanges();
      const busy = changes.some((c, i) => i < 2 && (c.checks === "running" || c.deployment === "running"));
      nextAt.current = Date.now() + (busy ? MINUTE : 5 * MINUTE);
      setView({ changes, readAt: Date.now() });
      setProblem(null);
    } catch (error) {
      nextAt.current = error instanceof LimitReached ? error.until : Date.now() + MINUTE;
      setProblem(
        error instanceof LimitReached
          ? `GitHub allows only a limited number of requests an hour. The list continues at ${formatDateTime(new Date(error.until).toISOString())}.`
          : "GitHub could not be reached. The list tries again in a minute.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible" || Date.now() < nextAt.current) return;
      nextAt.current = Date.now() + MINUTE;
      void load();
    };
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 10_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  return (
    <section aria-labelledby="deployments-title" className={cn("flex min-h-0 flex-col rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900", className)}>
      <div className="border-b border-zinc-100 p-5 pb-4 dark:border-zinc-800">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="deployments-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">GitHub &amp; Vercel Deployment Stream</h3>
            <p className="mt-0.5 text-xs text-zinc-500">The newest changes of this website, read live from GitHub.</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              void load();
            }}
            className="h-8 shrink-0 gap-1.5 text-xs"
          >
            <RefreshCw aria-hidden="true" className={cn("size-3.5", loading && "animate-spin")} /> Refresh
          </Button>
        </div>
        {live ? (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <Rocket aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 break-words"><strong className="font-semibold">Live now ({live.sha.slice(0, 7)}):</strong> {live.title}</span>
          </p>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 max-lg:max-h-[480px]">
        {problem ? <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{problem}</p> : null}
        {!view ? (
          <p className="py-6 text-center text-xs text-zinc-500">{loading ? "Reading the newest changes from GitHub…" : "Nothing to show yet."}</p>
        ) : (
          <ol className="space-y-3">
            {view.changes.map((change) => (
              <li key={change.sha} className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
                <p className="text-xs font-semibold break-words text-zinc-900 dark:text-zinc-100">{change.title}</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {change.at ? `${formatDateTime(change.at)} · ` : ""}
                  <a href={change.url} target="_blank" rel="noopener noreferrer" className="font-mono underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200">{change.sha.slice(0, 7)}</a>
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  <State state={change.checks} text={{ passed: "Checks passed", failed: "Checks failed", running: "Checks running", none: "Not checked separately" }[change.checks]} />
                  {live?.sha === change.sha ? (
                    <State state="passed" text="Live now" />
                  ) : (
                    <State state={change.deployment} text={{ passed: "Deployed", failed: "Deployment failed", running: "Deployment running", none: "Deployed with a later change" }[change.deployment]} />
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      {view ? <p className="border-t border-zinc-100 px-5 py-2.5 text-[11px] text-zinc-500 dark:border-zinc-800">Last read {formatDateTime(new Date(view.readAt).toISOString())}. Updates by itself.</p> : null}
    </section>
  );
}
