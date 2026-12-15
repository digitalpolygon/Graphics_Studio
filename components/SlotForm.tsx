"use client";

import { useEffect, useState } from "react";
import type { Slot } from "@/lib/client";

type Data = Record<string, unknown>;

let assetCache: Promise<string[]> | null = null;
function useAssets() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    assetCache ??= fetch("/api/assets").then((r) => r.json()).then((j) => j.assets as string[]);
    assetCache.then(setList);
  }, []);
  return list;
}

const input = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none";

/** Generic form for a template's slots (driven entirely by meta.json). */
export default function SlotForm({ slots, data, onChange }: { slots: Slot[]; data: Data; onChange: (d: Data) => void }) {
  const set = (k: string, v: unknown) => onChange({ ...data, [k]: v });
  return (
    <div className="flex flex-col gap-4">
      {slots.map((s) => (
        <Field key={s.key} slot={s} value={data[s.key]} onChange={(v) => set(s.key, v)} />
      ))}
    </div>
  );
}

function Field({ slot, value, onChange }: { slot: Slot; value: unknown; onChange: (v: unknown) => void }) {
  const assets = useAssets();
  const label = (
    <div className="flex justify-between text-xs font-medium text-slate-600 mb-1">
      <span>{slot.label}</span>
      {slot.maxChars && typeof value === "string" && (
        <span className={value.length > slot.maxChars ? "text-red-600" : "text-slate-400"}>
          {value.length}/{slot.maxChars}
        </span>
      )}
    </div>
  );
  const help = slot.help && <p className="mt-1 text-[11px] text-slate-400">{slot.help}</p>;
  const str = typeof value === "string" ? value : value == null ? "" : String(value);

  switch (slot.type) {
    case "textarea":
      return (
        <label className="block">
          {label}
          <textarea rows={3} value={str} onChange={(e) => onChange(e.target.value)} className={input} />
          {help}
        </label>
      );
    case "select":
      return (
        <label className="block">
          {label}
          <select value={str} onChange={(e) => onChange(e.target.value)} className={input}>
            {slot.options?.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      );
    case "toggle":
      return (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          {slot.label}
        </label>
      );
    case "image": {
      const folder = slot.assetFolder;
      const options = folder ? [...assets.filter((a) => a.startsWith(folder)), ...assets.filter((a) => !a.startsWith(folder))] : assets;
      return (
        <label className="block">
          {label}
          <div className="flex gap-2 items-center">
            {str && <img src={/^(https?:|\/)/.test(str) ? str : `/assets/${str}`} alt="" className="h-10 w-10 rounded object-cover ring-1 ring-slate-200" />}
            <select value={str} onChange={(e) => onChange(e.target.value)} className={input}>
              <option value="">— none —</option>
              {options.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          {help}
        </label>
      );
    }
    case "list": {
      const items = Array.isArray(value) ? (value as Data[]) : [];
      const fields = slot.fields ?? [];
      const update = (i: number, d: Data) => onChange(items.map((x, j) => (j === i ? d : x)));
      return (
        <fieldset className="rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-medium text-slate-600">{slot.label}</legend>
          <div className="flex flex-col gap-3">
            {items.map((item, i) => (
              <div key={i} className="relative rounded-md bg-slate-50 p-2 pr-7 flex flex-col gap-2">
                {fields.map((f) => (
                  <Field key={f.key} slot={f} value={item[f.key]} onChange={(v) => update(i, { ...item, [f.key]: v })} />
                ))}
                <button
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                  className="absolute top-1 right-1 px-1.5 text-slate-400 hover:text-red-600"
                  title="Remove"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={() => onChange([...items, Object.fromEntries(fields.map((f) => [f.key, f.default ?? f.options?.[0] ?? ""]))])}
            className="mt-2 text-xs text-brand hover:underline"
          >
            + Add {slot.label.toLowerCase().replace(/s$/, "")}
          </button>
        </fieldset>
      );
    }
    case "date":
      return (
        <label className="block">
          {label}
          <input type="date" value={str.slice(0, 10)} onChange={(e) => onChange(e.target.value)} className={input} />
          {help}
        </label>
      );
    case "icon":
      return (
        <label className="block">
          {label}
          <input value={str} onChange={(e) => onChange(e.target.value)} className={input} placeholder="lucide icon name, e.g. mic" />
          <p className="mt-1 text-[11px] text-slate-400">
            Any <a className="underline" href="https://lucide.dev/icons" target="_blank">lucide.dev</a> icon name
          </p>
        </label>
      );
    default:
      return (
        <label className="block">
          {label}
          <input value={str} onChange={(e) => onChange(e.target.value)} className={input} />
          {help}
        </label>
      );
  }
}
