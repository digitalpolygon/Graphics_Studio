import { generate } from "@/lib/generate";
import type { Attachment } from "@/lib/attachments";
import { originOf } from "@/lib/request";
import type { CallUsage } from "@/lib/usage";
import type { PostKind } from "@/lib/postKind";

export const runtime = "nodejs";
export const maxDuration = 300; // the longest Vercel Hobby allows (Pro: up to 800)

// POST { message, designId?, sizeId?, kind? } → runs the local claude CLI and returns the updated design.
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
    return Response.json(await generate({ message: message.trim(), designId, sizeId, attachments, attachmentUsage, connectionId, kind: kind === "blog" ? "blog" : "social", baseUrl: originOf(req) }));
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
