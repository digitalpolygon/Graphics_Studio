import { keys } from "@/lib/config";
import { fileResponse } from "@/lib/storage";

// Serves files from /assets (the project folder, or cloud storage on Vercel).
export async function GET(_req: Request, ctx: RouteContext<"/assets/[...path]">) {
  const { path: parts } = await ctx.params;
  return fileResponse([keys.assets, ...parts.map(decodeURIComponent)].join("/"), {
    "Cache-Control": "no-cache",
    // Fonts and CSS masks are CORS requests; export pages loaded via setContent have an opaque origin.
    "Access-Control-Allow-Origin": "*",
  });
}
