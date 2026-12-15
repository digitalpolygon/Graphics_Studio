import { testConnection } from "@/lib/ai";
import { readConnectionsFile, saveConnections } from "@/lib/connections";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST { id }: a tiny round trip (a few hundred tokens) to prove the key, model and JSON answers work.
export async function POST(req: Request) {
  const { id } = (await req.json()) as { id: string };
  const result = await testConnection(id);
  const raw = await readConnectionsFile();
  const c = raw.connections.find((x) => x.id === id);
  if (c) {
    c.lastTest = { ...result, at: new Date().toISOString() };
    await saveConnections(raw);
  }
  return Response.json(result);
}
