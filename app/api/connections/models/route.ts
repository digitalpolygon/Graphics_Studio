import { listModels } from "@/lib/ai";
import { getConnections } from "@/lib/connections";

export const runtime = "nodejs";

// POST { id }: the models this connection's key can use (free call, no tokens).
export async function POST(req: Request) {
  const { id } = (await req.json()) as { id: string };
  const conn = (await getConnections()).connections.find((c) => c.id === id);
  if (!conn) return Response.json({ error: "Save the connection first" }, { status: 404 });
  try {
    return Response.json({ models: await listModels(conn) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
