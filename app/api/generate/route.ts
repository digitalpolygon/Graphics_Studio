import { after } from "next/server";
import { BusyError, beginGeneration, runGeneration } from "@/lib/generate";
import type { Attachment } from "@/lib/attachments";
import { originOf } from "@/lib/request";
import type { CallUsage } from "@/lib/usage";
import type { PostKind } from "@/lib/postKind";

export const runtime = "nodejs";
export const maxDuration = 300; // the longest Vercel Hobby allows (Pro: up to 800); the work after the response shares it

/**
 * POST { message, designId?, sizeId?, kind? } → saves the post marked pending and returns it at once; the AI works on
 * it after the response, so reloading the page doesn't lose it. The page polls the post until `pending` is gone
 * (the new version, or `failed` with the reason).
 */
export async function POST(req: Request) {
  const { message, designId, sizeId, attachments, attachmentUsage, connectionId, kind } = (await req.json()) as {
    message: string;
    designId?: string;
    sizeId?: string;
    attachments?: Attachment[];
    attachmentUsage?: CallUsage[];
    connectionId?: string;
    kind?: PostKind;
  };
  if (!message?.trim()) return Response.json({ error: "Empty message" }, { status: 400 });
  try {
    const design = await beginGeneration({ message: message.trim(), designId, sizeId, kind: kind === "blog" ? "blog" : "social" });
    const baseUrl = originOf(req);
    after(() => runGeneration({ designId: design.id, message: message.trim(), sizeId: design.sizeId, attachments, attachmentUsage, connectionId, baseUrl }));
    return Response.json({ design });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: e instanceof BusyError ? 409 : 500 });
  }
}
