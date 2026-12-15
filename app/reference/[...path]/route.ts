import { keys } from "@/lib/config";
import { fileResponse } from "@/lib/storage";

// Serves files from /reference-designs (so attached references can be opened from the chat).
export async function GET(_req: Request, ctx: RouteContext<"/reference/[...path]">) {
  const { path: parts } = await ctx.params;
  return fileResponse([keys.references, ...parts.map(decodeURIComponent)].join("/"));
}
