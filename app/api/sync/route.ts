import { applySync, previewSync, syncAvailable } from "@/lib/sync";

export const runtime = "nodejs";
export const maxDuration = 300;

let running: Promise<unknown> | null = null;

const idsOf = (v: string | null | undefined) => (v ? v.split(",").filter(Boolean) : undefined);

// GET [?ids=a,b]: whether this app can push to live (a computer with the R2_* settings) and, if so, what a push of
// everything (or of those posts) would change. ?check=1 only answers whether it's available.
export async function GET(req: Request) {
  if (!syncAvailable) return Response.json({ available: false });
  const q = new URL(req.url).searchParams;
  if (q.get("check")) return Response.json({ available: true });
  try {
    return Response.json({ available: true, plan: await previewSync(idsOf(q.get("ids"))) });
  } catch (e) {
    return Response.json({ available: true, error: (e as Error).message }, { status: 500 });
  }
}

// POST [{ ids }]: push local changes (or only those posts) to the live app's storage.
export async function POST(req: Request) {
  if (!syncAvailable) return Response.json({ error: "Push to live isn't set up on this app" }, { status: 400 });
  if (running) return Response.json({ error: "A push is already running" }, { status: 409 });
  try {
    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    const job = applySync(Array.isArray(body.ids) && body.ids.length ? body.ids.map(String) : undefined);
    running = job;
    return Response.json({ result: await job });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  } finally {
    running = null;
  }
}
