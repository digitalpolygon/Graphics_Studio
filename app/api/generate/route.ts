import { after } from "next/server";
import { BusyError, beginGeneration, runGeneration } from "@/lib/generate";
import type { Attachment } from "@/lib/attachments";
import { originOf } from "@/lib/request";
import type { CallUsage } from "@/lib/usage";
import type { PostKind } from "@/lib/postKind";

export const runtime = "nodejs";
export const maxDuration = 300; // the longest Vercel Hobby allows (Pro: up to 800); the work after the response shares it

/**
 * POST { message, designId?, sizeId?, kind?, brandId? } → saves the post marked pending and returns it at once; the AI works on
 * it after the response, so reloading the page doesn't lose it. The page polls the post until `pending` is gone
 * (the new version, or `failed` with the reason).
 */
export async function POST(req: Request) {
  const { message, designId, sizeId, attachments, attachmentUsage, connectionId, kind, brandId } = (await req.json()) as {
    message: string;
    designId?: string;
    sizeId?: string;
    attachments?: Attachment[];
    attachmentUsage?: CallUsage[];
    connectionId?: string;
    kind?: PostKind;
    /** For a new post: the brand to make it for (the page sends the brand active when it was queued). */
    brandId?: string;
  };
  if (!message?.trim()) return Response.json({ error: "Empty message" }, { status: 400 });
  // only files filed into the asset library or reference designs may be attached, never other project files
  const files = attachments?.filter((a) => typeof a?.path === "string" && /^(assets|reference-designs)\/[^\0]+$/.test(a.path) && !a.path.split("/").includes(".."));
  try {
    const design = await beginGeneration({ message: message.trim(), designId, sizeId, kind: kind === "blog" ? "blog" : "social", brandId: typeof brandId === "string" ? brandId : undefined });
    const baseUrl = originOf(req);
    // on Vercel the work after the response shares this request's time limit (with a margin for saving)
    const deadline = process.env.VERCEL ? Date.now() + (maxDuration - 15) * 1000 : undefined;
    after(() => runGeneration({ designId: design.id, message: message.trim(), sizeId: design.sizeId, attachments: files, attachmentUsage, connectionId, baseUrl, deadline }));
    return Response.json({ design });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: e instanceof BusyError ? 409 : 500 });
  }
}
