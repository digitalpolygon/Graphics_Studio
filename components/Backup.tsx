"use client";

import { AlertTriangle, CheckCircle2, Download, FileArchive, HardDrive, Loader2, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, useConfirm, useToast } from "./ui";
import { fetchJson } from "@/lib/client";
import { PushToLive } from "./PushToLive";

type BackupInfo = { name: string; size: number; createdAt: string; kind: "export" | "safety" };
type Counts = { posts: number; trash: number; brands: number; templates: number; assets: number; references: number; files: number; bytes: number };
type Res = { storage: "fs" | "blob"; backups: BackupInfo[] };
type Mode = "replace" | "merge";
type Preview = {
  manifest: { createdAt: string; storage: "fs" | "blob"; includesSecrets: boolean; counts: Counts; version: number };
  add: number;
  overwrite: number;
  keep: number;
  remove: number;
};
type ImportResult = { written: number; kept: number; removed: number; safetyBackup: string };

const MB = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${(n / 1024 ** 2).toFixed(1)} MB`);
const errorText = (e: unknown) => {
  const m = (e as Error).message.replace(/^\d+ /, "");
  try {
    return JSON.parse(m).error ?? m;
  } catch {
    return m;
  }
};

/** Start the browser download of a saved backup. */
const downloadBackup = (name: string) => {
  const a = document.createElement("a");
  a.href = `/api/backup/download?name=${encodeURIComponent(name)}`;
  a.download = name;
  a.click();
};

/** Make a .studio.zip of everything and download it (also used by Posts → Backup everything). */
export async function exportBackup(): Promise<{ backup: BackupInfo; counts: Counts }> {
  const r = await fetchJson<{ backup: BackupInfo; counts: Counts }>("/api/backup", { method: "POST" });
  downloadBackup(r.backup.name);
  return r;
}

/** Send a file with progress; resolves with the response text. */
function send(method: string, url: string, file: File, onProgress: (pct: number) => void): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(file);
  });
}

/**
 * Send a .studio.zip to the server. On Vercel it goes straight to the storage bucket through a presigned link (no
 * request size limit); locally it's posted to the app. Returns the upload's key for /api/backup/import.
 */
async function uploadBackup(file: File, res: Res, onProgress: (pct: number) => void): Promise<string> {
  const url = `/api/backup/upload?name=${encodeURIComponent(file.name)}`;
  if (res.storage === "blob") {
    const { key, url: put } = await fetchJson<{ key: string; url: string }>(url, { method: "POST" });
    const r = await send("PUT", put, file, onProgress);
    if (r.status >= 300) throw new Error(`Upload to storage failed (${r.status}). Check the bucket's CORS settings (README).`);
    return key;
  }
  const r = await send("POST", url, file, onProgress);
  const body = (() => {
    try {
      return JSON.parse(r.text);
    } catch {
      return {};
    }
  })();
  if (r.status < 300 && body.key) return body.key;
  throw new Error(body.error ?? `Upload failed (${r.status})`);
}

/** Settings → Backup & restore: export everything as one .studio.zip, or import one (replace or merge). */
export default function Backup() {
  const toast = useToast();
  const confirm = useConfirm();
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState<"" | "export" | "upload" | "check" | "import">("");
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>("replace");
  const [upload, setUpload] = useState<{ key: string; preview: Preview } | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = () => fetchJson<Res>("/api/backup").then(setRes);
  useEffect(() => {
    load();
  }, []);

  async function doExport() {
    setBusy("export");
    try {
      const r = await exportBackup();
      toast(`Backup ready: ${r.counts.posts} posts, ${r.counts.assets} media files (${MB(r.backup.size)})`);
      load();
    } catch (e) {
      toast(`Export failed: ${errorText(e)}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function check(key: string, m: Mode) {
    setBusy("check");
    try {
      const preview = await fetchJson<Preview>("/api/backup/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, mode: m }) });
      setUpload({ key, preview });
    } catch (e) {
      setUpload(null);
      toast(errorText(e), "err");
    } finally {
      setBusy("");
    }
  }

  async function choose(f: File | null) {
    setDone(null);
    setUpload(null);
    setFile(f);
    if (!f || !res) return;
    if (!f.name.toLowerCase().endsWith(".studio.zip")) {
      toast("Choose a backup file ending in .studio.zip", "err");
      setFile(null);
      return;
    }
    setBusy("upload");
    setProgress(0);
    try {
      const key = await uploadBackup(f, res, setProgress);
      await check(key, mode);
    } catch (e) {
      toast(errorText(e), "err");
      setBusy("");
    }
  }

  async function changeMode(m: Mode) {
    setMode(m);
    if (upload) await check(upload.key, m);
  }

  async function doImport() {
    if (!upload) return;
    const p = upload.preview;
    const ok = await confirm({
      title: mode === "replace" ? "Replace your data with this backup?" : "Add this backup to your data?",
      body:
        mode === "replace" ? (
          <>
            Your posts, settings and AI connections become the backup&apos;s{p.remove ? <> and <b>{p.remove} of your current files are removed</b></> : null}. Its brands, prompts, templates and media are written over yours.
            A backup of everything as it is now is saved first, so you can undo this.
          </>
        ) : (
          <>Only things you don&apos;t have yet are added ({p.add} files). Nothing of yours is changed or removed. A backup of everything as it is now is saved first.</>
        ),
      confirmLabel: mode === "replace" ? "Replace" : "Merge",
      danger: mode === "replace",
      typeToConfirm: mode === "replace" ? "REPLACE" : undefined,
    });
    if (!ok) return;
    setBusy("import");
    try {
      const r = await fetchJson<ImportResult>("/api/backup/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: upload.key, mode, apply: true }) });
      setDone(r);
      setUpload(null);
      setFile(null);
      if (input.current) input.current.value = "";
      toast("Backup imported");
      load();
    } catch (e) {
      toast(`Import failed: ${errorText(e)}`, "err");
    } finally {
      setBusy("");
    }
  }

  async function remove(b: BackupInfo) {
    const ok = await confirm({
      title: "Delete this saved backup?",
      body: <>{b.name} is removed from {res?.storage === "blob" ? "cloud storage" : "data/backups"}. Copies you downloaded aren&apos;t affected.</>,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await fetchJson<{ backups: BackupInfo[] }>(`/api/backup?name=${encodeURIComponent(b.name)}&confirm=yes`, { method: "DELETE" });
      setRes((x) => x && { ...x, backups: r.backups });
    } catch (e) {
      toast(`Couldn't delete: ${errorText(e)}`, "err");
    }
  }

  if (!res) return <p className="text-slate-500">Loading…</p>;
  const p = upload?.preview;
  const c = p?.manifest.counts;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="rounded-xl bg-blue-50 p-4 text-sm text-slate-700">
        <p className="mb-2 flex items-center gap-2 font-semibold text-navy"><FileArchive size={16} /> One file with everything you&apos;ve made</p>
        <p>
          A backup (<code>.studio.zip</code>) holds every post (including the trash), every brand with its logos, fonts and instructions (and their history), settings, prompts, templates,
          uploaded photos and media, reference designs and the AI connections. Use it to move your work between computers or to Vercel, or to go back to an earlier state.
        </p>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
          <HardDrive size={13} /> Data is stored {res.storage === "blob" ? "in cloud storage (Cloudflare R2, shared by everyone using this app)" : "in this project folder on this computer"}.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        <p>Backups include the AI API keys from Connections. Keep the file somewhere private and only share it with people who may use those keys.</p>
      </div>

      {res.storage === "fs" && (
        <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h3 className="font-semibold text-navy">Push to live</h3>
          <p className="mb-4 text-sm text-slate-500">
            This computer is the main copy. Send the posts, thumbnails, brands, templates, fonts and media you changed here to the live app, without a backup.
            Only changed files are sent; files someone edited on live are kept, and AI connections stay private. Needs the <code>R2_*</code> settings in <code>.env.local</code>.
          </p>
          <PushToLive onDone={load} />
        </section>
      )}

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h3 className="font-semibold text-navy">Export</h3>
        <p className="mb-4 text-sm text-slate-500">Makes a compressed backup of everything and downloads it. The latest export is also kept under Saved backups below.</p>
        <Button variant="accent" onClick={doExport} disabled={!!busy}>
          {busy === "export" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} {busy === "export" ? "Making the backup…" : "Export backup (.studio.zip)"}
        </Button>
      </section>

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h3 className="font-semibold text-navy">Import</h3>
        <p className="mb-4 text-sm text-slate-500">Choose a <code>.studio.zip</code>. You&apos;ll see what&apos;s in it before anything changes.</p>

        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          {([
            ["replace", "Replace", "Make this app match the backup: its posts, settings and connections replace yours. Best for moving to a new computer or deployment."],
            ["merge", "Merge", "Only add what you don't have yet: new posts, brands, media and connections. Nothing of yours is changed."],
          ] as const).map(([id, label, hint]) => (
            <label key={id} className={`flex cursor-pointer gap-2 rounded-lg p-3 text-sm ring-1 ${mode === id ? "bg-blue-50 ring-brand" : "ring-slate-200 hover:ring-slate-300"}`}>
              <input type="radio" name="import-mode" checked={mode === id} onChange={() => changeMode(id)} disabled={busy === "upload" || busy === "import"} className="mt-0.5" />
              <span>
                <b className="text-navy">{label}</b>
                <span className="block text-xs text-slate-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>

        <input ref={input} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => input.current?.click()} disabled={!!busy}>
            <Upload size={15} /> {file ? "Choose another file" : "Choose a backup…"}
          </Button>
          {file && <span className="text-sm text-slate-600">{file.name} ({MB(file.size)})</span>}
        </div>

        {busy === "upload" && (
          <div className="mt-4">
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">Uploading… {Math.round(progress)}%</p>
          </div>
        )}
        {busy === "check" && <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> Checking the backup…</p>}

        {p && c && (
          <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm">
            <p className="font-medium text-navy">
              Backup from {new Date(p.manifest.createdAt).toLocaleString()} ({p.manifest.storage === "blob" ? "made on Vercel" : "made on a computer"})
            </p>
            <p className="mt-1 text-slate-600">
              {c.posts} posts, {c.trash} in the trash, {c.brands ?? 0} brands, {c.templates} templates, {c.assets} media files, {c.references} reference designs. {c.files} files, {MB(c.bytes)}.
            </p>
            <p className="mt-2 text-slate-600">
              {mode === "replace"
                ? `Importing adds ${p.add} files, overwrites ${p.overwrite}${p.remove ? ` and removes ${p.remove} of your saved files that aren't in the backup` : ""}.`
                : `Importing adds ${p.add} files and keeps your version of ${p.keep} (connection and category lists are combined).`}
            </p>
            <Button variant={mode === "replace" ? "danger" : "accent"} className="mt-3" onClick={doImport} disabled={!!busy}>
              {busy === "import" ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />} {busy === "import" ? "Importing…" : mode === "replace" ? "Replace with this backup" : "Merge this backup"}
            </Button>
          </div>
        )}

        {done && (
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
            <p>
              Imported: {done.written} files written{done.kept ? `, ${done.kept} kept as they were` : ""}{done.removed ? `, ${done.removed} removed` : ""}. Your previous state is saved as{" "}
              <button className="font-medium underline" onClick={() => downloadBackup(done.safetyBackup)}>{done.safetyBackup}</button>. Reload other open tabs to see the changes.
            </p>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h3 className="mb-3 font-semibold text-navy">Saved backups</h3>
        {res.backups.length ? (
          <ul className="divide-y divide-slate-100">
            {res.backups.map((b) => (
              <li key={b.name} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700" title={b.name}>{b.name}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${b.kind === "safety" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                  {b.kind === "safety" ? "Before import" : "Export"}
                </span>
                <span className="w-40 text-xs text-slate-500">{new Date(b.createdAt).toLocaleString()}</span>
                <span className="w-16 text-right text-xs text-slate-500">{MB(b.size)}</span>
                <Button size="sm" onClick={() => downloadBackup(b.name)}><Download size={13} /> Download</Button>
                <Button size="sm" variant="ghost" onClick={() => remove(b)} title="Delete this saved copy"><Trash2 size={13} /></Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">None yet. The latest export and the automatic backups made before the last 3 imports appear here.</p>
        )}
      </section>
    </div>
  );
}
