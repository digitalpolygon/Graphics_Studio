"use client";

import { useEffect, useRef, useState } from "react";
import { Type, X } from "lucide-react";
import SlotForm from "./SlotForm";
import { fetchJson, type Design, type TemplatesResponse } from "@/lib/client";
import type { Slot } from "@/lib/templates";

type Data = Record<string, unknown>;

/**
 * Every text in the graphic as a form (the design's slots, list items such as panelists, and texts made editable on
 * the canvas). Changes are saved as you type and the previews update; the AI's next refinement starts from them.
 */
export default function TextPanel({ design, lib, onSaved, onClose }: { design: Design; lib: TemplatesResponse; onSaved: (d: Design) => void; onClose: () => void }) {
  const tpl = design.body?.templateId ? lib.templates.find((t) => t.id === design.body!.templateId) : undefined;
  const slots: Slot[] = [
    ...((tpl ? tpl.slots : design.body?.slots) ?? []),
    // texts linked on the canvas ("make this text editable") are stored in data under their own key
    ...[...(tpl?.fields ?? []), ...(design.fields ?? [])].map((f) => ({ key: f.key, type: "textarea", label: f.label }) as Slot),
  ].filter((s, i, all) => all.findIndex((x) => x.key === s.key) === i);
  const [data, setData] = useState<Data>(() => design.body?.data ?? {});
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(data);

  useEffect(() => () => clearTimeout(timer.current), []);

  function change(next: Data) {
    setData(next);
    latest.current = next;
    setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const d = await fetchJson<Design>(`/api/designs/${design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: latest.current }) });
        if (latest.current === next) {
          onSaved(d);
          setState("saved");
        }
      } catch {
        setState("error");
      }
    }, 700);
  }

  return (
    <aside className="flex max-h-[calc(100vh-7rem)] w-full flex-col rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 xl:sticky xl:top-4 xl:w-96 xl:shrink-0">
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 font-semibold text-navy"><Type size={16} /> Text</h2>
          <p className="text-[11px] text-slate-500">
            {state === "saving" ? "Saving…" : state === "error" ? <span className="text-red-600">Couldn&apos;t save. Change something to try again.</span> : "Saved. Every variation updates."}
          </p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" title="Close"><X size={16} /></button>
      </div>
      <div className="overflow-y-auto px-4 py-3">
        {slots.length ? (
          <SlotForm slots={slots} data={data} onChange={change} />
        ) : (
          <p className="text-sm text-slate-500">This graphic has no editable text yet. Ask the AI in the chat to make its texts editable.</p>
        )}
        {slots.length > 0 && (
          <p className="mt-4 text-[11px] text-slate-400">
            Text that isn&apos;t listed here is written into the layout: ask the AI in the chat to make it editable and it shows up here.
          </p>
        )}
      </div>
    </aside>
  );
}
