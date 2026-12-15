import { saveToInbox, sortInbox } from "@/lib/attachments";
import { getDesign, saveDesign } from "@/lib/designs";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST multipart/form-data: files[] (+ message, designId, recordOnly).
 * Saves the files, lets the AI file them into /assets or /reference-designs and returns where each one went.
 * With recordOnly=1 and a designId (files sent without a chat message), the result is also noted in that chat.
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return Response.json({ error: "No files" }, { status: 400 });
  const message = String(form.get("message") ?? "");
  try {
    const inbox = await saveToInbox(files);
    const designId = String(form.get("designId") ?? "");
    const { attachments, usage } = await sortInbox(inbox, message, designId || undefined);
    if (form.get("recordOnly") === "1" && designId) {
      const d = await getDesign(designId);
      if (d) {
        const at = new Date().toISOString();
        d.messages.push({ role: "user", text: "", at, attachments });
        d.messages.push({ role: "assistant", text: savedSummary(attachments), at, usage: usage ? [usage] : undefined });
        if (usage) d.usage = [...(d.usage ?? []), usage];
        await saveDesign(d);
      }
    }
    return Response.json({ attachments, usage });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

function savedSummary(list: { name: string; path: string }[]) {
  return `Saved ${list.length} file${list.length > 1 ? "s" : ""}:\n${list.map((a) => `• ${a.name} → ${a.path}`).join("\n")}`;
}
