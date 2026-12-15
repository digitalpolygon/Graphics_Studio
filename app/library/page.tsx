"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { LayoutTemplate } from "lucide-react";
import Preview from "@/components/Preview";
import { PageHeader, PageLoading, Segmented, SidePanel, SideItem } from "@/components/ui";
import { fetchJson, type Category, type TemplatesResponse } from "@/lib/client";

export default function LibraryPage() {
  const [res, setRes] = useState<TemplatesResponse | null>(null);
  const [active, setActive] = useState<string>("all");
  const [variation, setVariation] = useState("light");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    fetchJson<TemplatesResponse>("/api/templates").then(setRes);
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    res?.templates.forEach((t) => (c[t.category] = (c[t.category] ?? 0) + 1));
    return c;
  }, [res]);

  if (!res) return <PageLoading label="Loading templates…" />;
  const shown = res.templates.filter((t) => active === "all" || t.category === active);
  const square = res.settings.sizes.find((s) => s.id === res.settings.defaultSize) ?? res.settings.sizes[0];

  async function saveCategories(list: Category[]) {
    const saved = await fetchJson<Category[]>("/api/categories", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(list),
    });
    setRes((r) => (r ? { ...r, categories: saved } : r));
  }

  return (
    <div className="flex min-h-screen">
      <SidePanel
        icon={LayoutTemplate}
        title="Categories"
        action={<button onClick={() => setEditing((e) => !e)} className="rounded-md px-2 py-1 text-xs font-medium text-brand transition hover:bg-blue-50">{editing ? "Done" : "Edit"}</button>}
      >
        <CatButton label="All templates" count={res.templates.length} on={active === "all"} onClick={() => setActive("all")} />
        {res.categories.map((c, i) =>
          editing ? (
            <div key={c.id} className="flex gap-1">
              <input
                defaultValue={c.name}
                onBlur={(e) => {
                  if (e.target.value.trim() && e.target.value !== c.name) {
                    const next = [...res.categories];
                    next[i] = { ...c, name: e.target.value };
                    saveCategories(next);
                  }
                }}
                className="field min-w-0 flex-1 px-2 py-1"
              />
              <button
                title={counts[c.id] ? "Move its templates to another category first" : "Delete category"}
                disabled={!!counts[c.id]}
                onClick={() => saveCategories(res.categories.filter((x) => x.id !== c.id))}
                className="px-2 text-slate-400 hover:text-red-600 disabled:opacity-30"
              >
                ×
              </button>
            </div>
          ) : (
            <CatButton key={c.id} label={c.name} count={counts[c.id] ?? 0} on={active === c.id} onClick={() => setActive(c.id)} />
          ),
        )}
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = (e.currentTarget.elements.namedItem("name") as HTMLInputElement);
              if (input.value.trim()) saveCategories([...res.categories, { id: "", name: input.value }]);
              input.value = "";
            }}
            className="flex gap-1 mt-2"
          >
            <input name="name" placeholder="New category" className="field min-w-0 flex-1 px-2 py-1" />
            <button className="rounded-lg bg-navy px-2.5 text-sm text-white transition hover:bg-brand">Add</button>
          </form>
        )}
      </SidePanel>

      <section className="min-w-0 flex-1">
        <PageHeader
          icon={LayoutTemplate}
          title="Templates"
          description={<>{shown.length} template{shown.length === 1 ? "" : "s"} · click one to edit content, switch sizes and export</>}
          actions={<Segmented value={variation} onChange={setVariation} title="Preview in this variation" options={res.settings.variations.map((v) => [v, <span key={v} className="capitalize">{v}</span>])} />}
        />

        <div className="p-8">
        <div className="grid gap-6 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {shown.map((t, i) => (
            <div key={`${active}-${t.id}`} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }} className="group relative animate-rise rounded-xl bg-white shadow-sm ring-1 ring-slate-200 overflow-hidden transition duration-300 hover:-translate-y-1 hover:ring-brand hover:shadow-xl hover:shadow-navy/10">
              <Link href={`/library/${t.id}`} className="block">
                <Preview spec={{ templateId: t.id, sizeId: square.id, variation, v: t.updatedAt }} size={square} />
                <div className="p-3">
                  <div className="font-semibold text-sm text-navy group-hover:text-brand">{t.name}</div>
                  <div className="text-xs text-slate-500">
                    {res.categories.find((c) => c.id === t.category)?.name ?? t.category}
                  </div>
                </div>
              </Link>
            </div>
          ))}
        </div>
        </div>
      </section>
    </div>
  );
}

function CatButton({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <SideItem on={on} onClick={onClick} className="flex justify-between">
      <span className="truncate">{label}</span>
      <span className={on ? "text-white/70" : "text-slate-400"}>{count}</span>
    </SideItem>
  );
}
