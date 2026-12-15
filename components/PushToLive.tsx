"use client";

import { CloudUpload, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, useConfirm, useToast } from "./ui";
import { fetchJson } from "@/lib/client";

type Item = { key: string; size: number; reason: "new" | "changed" | "replaces-live" };
type Plan = { upload: Item[]; remove: string[]; keptLive: string[]; unchanged: number; bytes: number; pushedAt?: string };

const MB = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const posts = (keys: string[]) => keys.filter((k) => /^data\/(designs|trash)\/[^/]+\.json$/.test(k)).length;

let availability: Promise<boolean> | undefined;
/** True on a computer that can push to live (asked once per page). */
export function useLiveSync() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    availability ??= fetchJson<{ available: boolean }>("/api/sync?check=1").then((r) => r.available, () => false);
    availability.then(setAvailable);
  }, []);
  return available;
}

/**
 * "Push to live" (only on a computer with the R2_* settings): sends what changed here to the live app, after showing
 * what will change. With ids, only those posts (or videos: `noun`) and the files they use. Renders nothing on the live app.
 */
export function PushToLive({ ids, label = "Push to live", size, noun = "post", onDone }: { ids?: string[]; label?: string; size?: "sm" | "md"; noun?: "post" | "video"; onDone?: () => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  const available = useLiveSync();
  const [busy, setBusy] = useState<"" | "check" | "push">("");
  if (!available) return null;
  const these = (n: number) => (n === 1 ? `this ${noun}` : `${n} ${noun}s`);

  async function push() {
    setBusy("check");
    try {
      const { plan } = await fetchJson<{ plan: Plan }>(`/api/sync${ids ? `?ids=${encodeURIComponent(ids.join(","))}` : ""}`);
      if (!plan.upload.length && !plan.remove.length) {
        toast(`${ids ? (ids.length === 1 ? `This ${noun} is` : `These ${noun}s are`) + " already" : "Live is"} up to date${plan.keptLive.length ? ` (${plan.keptLive.length} files edited on live were kept)` : ""}`);
        return;
      }
      const replaces = plan.upload.filter((u) => u.reason === "replaces-live").length;
      const ok = await confirm({
        title: ids ? `Push ${these(ids.length)} to live?` : "Push your changes to live?",
        body: (
          <div className="space-y-2">
            <ul className="list-disc pl-5">
              <li>
                <b>{plan.upload.length}</b> files sent ({MB(plan.bytes)}), including <b>{posts(plan.upload.map((u) => u.key))}</b> posts
              </li>
              {plan.remove.length > 0 && (
                <li>
                  <b>{plan.remove.length}</b> files you deleted here are deleted on live
                </li>
              )}
              {plan.keptLive.length > 0 && <li>{plan.keptLive.length} files someone changed on live are kept as they are</li>}
            </ul>
            {replaces > 0 && <p className="text-amber-700">{replaces} files differ on live and are replaced with your version (first push from this computer).</p>}
            <p className="text-xs text-slate-500">AI connections (API keys) and the usage log aren&apos;t sent.</p>
          </div>
        ),
        confirmLabel: "Push to live",
      });
      if (!ok) return;
      setBusy("push");
      const { result } = await fetchJson<{ result: Plan }>("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
      toast(`Pushed ${result.upload.length} files to live${result.remove.length ? `, removed ${result.remove.length}` : ""}`);
      onDone?.();
    } catch (e) {
      toast(`Push failed: ${(e as Error).message}`, "err");
    } finally {
      setBusy("");
    }
  }

  return (
    <Button
      onClick={push}
      disabled={!!busy}
      size={size}
      title={ids ? (noun === "video" ? "Send this video, its rendered MP4, its media and the posts it shows to the live app" : "Send this post, its thumbnail and the photos and media it uses to the live app") : "Send posts, thumbnails, brands, templates and media changed on this computer to the live app"}
    >
      {busy ? <Loader2 size={size === "sm" ? 14 : 16} className="animate-spin" /> : <CloudUpload size={size === "sm" ? 14 : 16} />}
      {label && <> {busy === "check" ? "Checking…" : busy === "push" ? "Pushing…" : label}</>}
    </Button>
  );
}
