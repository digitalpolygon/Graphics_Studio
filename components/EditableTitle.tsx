"use client";

import { Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Click to rename: Enter or clicking away saves, Esc cancels. Empty names are ignored. */
export default function EditableTitle({
  value,
  onSave,
  className = "",
  inputClassName = "",
}: {
  value: string;
  onSave: (title: string) => Promise<void> | void;
  className?: string;
  inputClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  async function finish(save: boolean) {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    setEditing(false);
    if (save && next && next !== value) await onSave(next);
    else setDraft(value);
  }

  if (editing)
    return (
      <input
        ref={input}
        value={draft}
        maxLength={120}
        aria-label="Post name"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") finish(false);
        }}
        className={`min-w-0 flex-1 rounded-md border border-brand bg-white px-2 py-0.5 outline-none ring-2 ring-brand/20 ${inputClassName}`}
      />
    );

  return (
    <button
      type="button"
      onClick={() => {
        done.current = false;
        setEditing(true);
      }}
      title="Click to rename"
      className={`group flex min-w-0 items-center gap-1.5 rounded-md text-left hover:bg-slate-100 ${className}`}
    >
      <span className="truncate">{value}</span>
      <Pencil size={14} className="shrink-0 text-slate-300 group-hover:text-brand" />
    </button>
  );
}
