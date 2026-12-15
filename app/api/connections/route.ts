import { PROVIDERS, getConnections, isMasked, newConnectionId, publicConnections, readConnectionsFile, saveConnections, type Connection, type ConnectionsFile } from "@/lib/connections";

export const runtime = "nodejs";

// GET: connections with API keys masked, plus provider info for the Settings page.
export async function GET() {
  return Response.json({ ...(await publicConnections()), providers: PROVIDERS });
}

// PUT { connections, fallback }: masked or empty keys keep the stored key; send clearKey: true to remove one.
export async function PUT(req: Request) {
  const body = (await req.json()) as Omit<ConnectionsFile, "connections"> & { connections: (Connection & { clearKey?: boolean })[] };
  if (!Array.isArray(body.connections)) return Response.json({ error: "Expected connections" }, { status: 400 });
  const stored = (await getConnections()).connections;
  // keys that only come from .env.local are never written to the file
  const fromFile = (await readConnectionsFile()).connections;
  const connections = body.connections
    .filter((c) => PROVIDERS[c.provider])
    .map(({ clearKey, ...c }) => {
      const prev = fromFile.find((p) => p.id === c.id);
      const key = clearKey ? "" : isMasked(c.apiKey) || !c.apiKey?.trim() ? (prev?.apiKey ?? "") : c.apiKey.trim();
      const old = stored.find((p) => p.id === c.id);
      // changing key, model or address makes the last test result stale
      const changed = !old || key !== (prev?.apiKey ?? "") || c.model !== old.model || (c.baseUrl ?? "") !== (old.baseUrl ?? "");
      return {
        id: c.id || newConnectionId(),
        provider: c.provider,
        label: c.label?.trim() || PROVIDERS[c.provider].name,
        apiKey: key || undefined,
        model: c.model?.trim() ?? "",
        baseUrl: c.baseUrl?.trim() || undefined,
        enabled: !!c.enabled,
        lastTest: changed ? undefined : old?.lastTest,
      };
    });
  await saveConnections({ connections, fallback: !!body.fallback });
  return Response.json({ ...(await publicConnections()), providers: PROVIDERS });
}
