"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, ChevronUp, Clock, ListOrdered, Loader2, X, XCircle } from "lucide-react";
import { useToast } from "./ui";
import { usageChanged } from "./Usage";
import { fetchJson, pageOf, type Attachment, type CallUsage, type Design, type PostKind } from "@/lib/client";

/**
 * App-wide generation queue. Generate/Refine add a job here instead of waiting on the page, so you can leave the page
 * or start the next graphic straight away. Jobs run one at a time, in order. Once a job is handed to the server
 * (/api/generate) the server owns it and a reload doesn't lose it; jobs still waiting here live only in this tab
 * (the browser warns before closing it).
 */
export type JobStatus = "queued" | "uploading" | "starting" | "running" | "done" | "failed";
export type Job = {
  id: string;
  kind: PostKind;
  text: string;
  files: File[];
  /** The post it refines, or the new post once the server has created it. */
  designId?: string;
  /** Title for the queue panel: the post's title, or the start of the message. */
  title: string;
  sizeId: string;
  connectionId?: string;
  brandId?: string;
  status: JobStatus;
  error?: string;
  startedAt?: string;
};
type NewJob = Pick<Job, "kind" | "text" | "files" | "designId" | "sizeId" | "connectionId"> & { title?: string };

type Queue = {
  jobs: Job[];
  enqueue: (j: NewJob) => string;
  dismiss: (id: string) => void;
};
const QueueCtx = createContext<Queue>({ jobs: [], enqueue: () => "", dismiss: () => {} });
export const useQueue = () => useContext(QueueCtx);

export const isActive = (j: Job) => j.status !== "done" && j.status !== "failed";
/** Jobs not yet handed to the server: lost if this tab closes. */
const isLocal = (j: Job) => j.status === "queued" || j.status === "uploading" || j.status === "starting";
const POLL_MS = 2500;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function QueueProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  // the runner reads the list between jobs, so the ref is kept in step with every change
  const jobsRef = useRef(jobs);
  const runningRef = useRef(false);
  const toast = useToast();

  const update = useCallback((fn: (js: Job[]) => Job[]) => {
    jobsRef.current = fn(jobsRef.current);
    setJobs(jobsRef.current);
  }, []);
  const patch = useCallback((id: string, p: Partial<Job>) => update((js) => js.map((j) => (j.id === id ? { ...j, ...p } : j))), [update]);
  const dismiss = useCallback((id: string) => update((js) => js.filter((j) => j.id !== id || (isActive(j) && j.status !== "queued"))), [update]);

  // Runs one job start to finish. Never throws: a failure is saved on the job (or, from the AI, on the post).
  const run = useCallback(async (job: Job) => {
    const startedAt = new Date().toISOString();
    try {
      let attachments: Attachment[] = [];
      let attachmentUsage: CallUsage[] = [];
      if (job.files.length) {
        patch(job.id, { status: "uploading", startedAt });
        const fd = new FormData();
        job.files.forEach((f) => fd.append("files", f));
        fd.append("message", job.text);
        if (job.designId) fd.append("designId", job.designId);
        const filed = await fetchJson<{ attachments: Attachment[]; usage?: CallUsage }>("/api/attachments", { method: "POST", body: fd });
        attachments = filed.attachments;
        if (filed.usage) attachmentUsage = [filed.usage];
        usageChanged();
      }
      patch(job.id, { status: "starting", startedAt });
      const body = JSON.stringify({ message: job.text, designId: job.designId, sizeId: job.sizeId, attachments, attachmentUsage, connectionId: job.connectionId, kind: job.kind, brandId: jobsRef.current.find((j) => j.id === job.id)?.brandId });
      let started: Design | null = null;
      // the post may still be busy with a generation this queue didn't start (another tab, or before a reload): wait for it
      while (!started) {
        const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body });
        if (res.status === 409) {
          await wait(POLL_MS * 2);
          continue;
        }
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error || `${res.status} ${res.statusText}`);
        started = ((await res.json()) as { design: Design }).design;
      }
      patch(job.id, { status: "running", designId: started.id, title: started.title || job.title, startedAt: started.pending?.startedAt ?? startedAt });
      window.dispatchEvent(new CustomEvent("design-changed", { detail: started.id }));
      // the AI works on the server; check the post until the new version (or the failure) is saved
      let d = started;
      while (d.pending) {
        await wait(POLL_MS);
        d = await fetchJson<Design>(`/api/designs/${d.id}`).catch(() => d);
      }
      window.dispatchEvent(new CustomEvent("design-changed", { detail: d.id }));
      usageChanged();
      if (d.failed) {
        patch(job.id, { status: "failed", error: d.failed.error, title: d.title || job.title });
        toast(`“${d.title || job.title}” failed: ${d.failed.error}`, "err");
      } else {
        patch(job.id, { status: "done", title: d.title || job.title });
        toast(`“${d.title || job.title}” is ready`);
      }
    } catch (e) {
      const error = (e as Error).message.replace(/^\d+ /, "");
      patch(job.id, { status: "failed", error });
      toast(`“${job.title}” failed: ${error}`, "err");
    }
  }, [patch, toast]);

  // one at a time, oldest first, until none are waiting
  const pump = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      for (let next; (next = jobsRef.current.find((j) => j.status === "queued")); ) await run(next);
    } finally {
      runningRef.current = false;
    }
  }, [run]);

  const enqueue = useCallback((j: NewJob) => {
    const id = Math.random().toString(36).slice(2, 10);
    const title = j.title || j.text.replace(/\s+/g, " ").slice(0, 60) || "New post";
    update((js) => [...js, { ...j, id, title, status: "queued" }]);
    // a new post is made for the brand active when it was queued, even if the brand is switched while it waits
    if (!j.designId) fetchJson<{ active: string }>("/api/brands").then((r) => r.active && patch(id, { brandId: r.active }), () => {}).finally(pump);
    else pump();
    return id;
  }, [update, patch, pump]);

  // jobs still waiting in this tab would be lost if it closed
  const hasLocal = jobs.some(isLocal);
  useEffect(() => {
    if (!hasLocal) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasLocal]);

  return (
    <QueueCtx.Provider value={{ jobs, enqueue, dismiss }}>
      {children}
      <QueuePanel jobs={jobs} dismiss={dismiss} />
    </QueueCtx.Provider>
  );
}

/** The floating list of queued, running and finished jobs (bottom right). */
function QueuePanel({ jobs, dismiss }: { jobs: Job[]; dismiss: (id: string) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const shown = jobs.length > 0;

  // keep toasts above the panel
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) {
      root.style.removeProperty("--queue-h");
      return;
    }
    const ro = new ResizeObserver(() => root.style.setProperty("--queue-h", `${el.offsetHeight + 8}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--queue-h");
    };
  }, [shown]);

  if (!jobs.length) return null;
  const active = jobs.filter(isActive);
  const queued = jobs.filter((j) => j.status === "queued").length;
  const openJob = (j: Job) => router.push(j.designId ? `${pageOf(j.kind)}?d=${j.designId}` : `${pageOf(j.kind)}?job=${j.id}`);

  return (
    <div ref={ref} className="fixed bottom-4 right-4 z-[105] w-80 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-navy hover:bg-slate-50">
        {active.length ? <Loader2 size={15} className="animate-spin text-brand" /> : <ListOrdered size={15} className="text-slate-400" />}
        <span className="flex-1">
          {active.length ? `Generating${queued ? ` · ${queued} in queue` : ""}` : "Generations finished"}
        </span>
        {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>
      {open && (
        <ul className="max-h-72 overflow-y-auto border-t border-slate-100">
          {jobs.map((j) => (
            <li key={j.id} className="flex items-center gap-2 px-4 py-2 text-xs hover:bg-slate-50">
              <StatusIcon status={j.status} />
              <button onClick={() => openJob(j)} className="min-w-0 flex-1 text-left" title={j.error || j.text}>
                <span className="block truncate font-medium text-slate-800">{j.title}</span>
                <span className={`block truncate ${j.status === "failed" ? "text-red-600" : "text-slate-500"}`}>
                  {j.designId && j.status === "queued" ? "Refine · " : ""}
                  {label(j, jobs)}
                </span>
              </button>
              {(j.status === "queued" || !isActive(j)) && (
                <button onClick={() => dismiss(j.id)} title={j.status === "queued" ? "Remove from the queue" : "Clear"} className="shrink-0 text-slate-400 hover:text-red-600">
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: JobStatus }) {
  if (status === "done") return <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />;
  if (status === "failed") return <XCircle size={15} className="shrink-0 text-red-600" />;
  if (status === "queued") return <Clock size={15} className="shrink-0 text-slate-400" />;
  return <Loader2 size={15} className="shrink-0 animate-spin text-brand" />;
}

/** Short status line for a job; `ahead` counts the jobs before a queued one. */
export function label(j: Job, jobs: Job[]) {
  switch (j.status) {
    case "queued": {
      const ahead = jobs.filter(isActive).findIndex((x) => x.id === j.id);
      return ahead > 0 ? `Waiting · ${ahead} ahead` : "Waiting";
    }
    case "uploading":
      return "Filing attachments…";
    case "starting":
      return "Starting…";
    case "running":
      return "Designing and checking…";
    case "done":
      return "Ready · click to open";
    case "failed":
      return j.error || "Failed";
  }
}
