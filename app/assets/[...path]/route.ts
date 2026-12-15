import { keys } from "@/lib/config";
import { decode, fileResponse } from "@/lib/storage";

// Serves files from /assets (the project folder, or cloud storage on Vercel).
export async function GET(req: Request, ctx: RouteContext<"/assets/[...path]">) {
  const { path: parts } = await ctx.params;
  const key = [keys.assets, ...parts.map(decode)].join("/");
  return fileResponse(
    key,
    {
      // fonts rarely change under the same name: kept for a day; everything else is revalidated (a 304 when unchanged)
      "Cache-Control": key.startsWith(`${keys.assets}/fonts/`) ? "private, max-age=86400" : "private, no-cache",
      // Fonts and CSS masks are CORS requests; export pages loaded via setContent have an opaque origin.
      "Access-Control-Allow-Origin": "*",
    },
    req,
  );
}
