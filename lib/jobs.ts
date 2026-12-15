import { keys } from "./config";
import { getDesign, saveDesign, type Design } from "./designs";
import { storage } from "./storage";

/**
 * Background AI generations. The request that starts one returns at once and the work runs after the response
 * (next/server `after`), so a page reload or a closed tab doesn't lose it: the post carries `pending` until it's done.
 * While it runs, a heartbeat file (data/jobs/<post id>.json) is touched every few seconds. A post that's still pending
 * with no fresh heartbeat lost its generation (the app restarted, or the platform's time limit ended it).
 */
const JOBS = `${keys.data}/jobs`;
const BEAT_MS = 10_000;
const STALE_MS = 60_000;

type Beat = { designId: string; startedAt: string; beat: string };
const jobKey = (id: string) => `${JOBS}/${id.replace(/[^\w-]/g, "")}.json`;

/** Runs work for a post with a heartbeat, always removing the heartbeat afterwards. */
export async function withHeartbeat<T>(designId: string, work: () => Promise<T>): Promise<T> {
  const startedAt = new Date().toISOString();
  const touch = () => storage.writeJson(jobKey(designId), { designId, startedAt, beat: new Date().toISOString() } satisfies Beat).catch(() => {});
  await touch();
  const timer = setInterval(touch, BEAT_MS);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    await storage.remove(jobKey(designId)).catch(() => {});
  }
}

/** Whether a generation for this post is running right now (its heartbeat is fresh). */
export async function isRunning(designId: string) {
  const b = await storage.readJson<Beat | null>(jobKey(designId), null);
  return !!b && Date.now() - Date.parse(b.beat) < STALE_MS;
}

/**
 * A post as it really is: one marked pending whose generation is no longer running is turned into a failed message
 * (so the page stops waiting and offers the message again). A post that was only just marked gets a grace period.
 */
export async function settle(d: Design): Promise<Design> {
  if (!d.pending || Date.now() - Date.parse(d.pending.startedAt) < STALE_MS || (await isRunning(d.id))) return d;
  const fresh = (await getDesign(d.id)) ?? d;
  if (!fresh.pending) return fresh;
  fresh.failed = { message: fresh.pending.message, error: "The design was interrupted before it finished (the app restarted or the request took too long). Send the message again.", at: new Date().toISOString() };
  delete fresh.pending;
  await saveDesign(fresh);
  return fresh;
}
