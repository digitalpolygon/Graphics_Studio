"use client";

import Link from "next/link";
import Preview from "@/components/Preview";
import type { Category, Settings, TemplateMeta } from "@/lib/client";

/** Template cards with live previews in the default size; each opens the template (Templates page, Posts → Templates). */
export default function TemplateGrid({ templates, categories, settings, variation, animKey = "" }: { templates: TemplateMeta[]; categories: Category[]; settings: Settings; variation: string; animKey?: string }) {
  const square = settings.sizes.find((s) => s.id === settings.defaultSize) ?? settings.sizes[0];
  return (
    <div className="grid gap-6 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
      {templates.map((t, i) => (
        <div key={`${animKey}-${t.id}`} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }} className="group relative animate-rise rounded-xl bg-white shadow-sm ring-1 ring-slate-200 overflow-hidden transition duration-300 hover:-translate-y-1 hover:ring-brand hover:shadow-xl hover:shadow-navy/10">
          <Link href={`/library/${t.id}`} className="block">
            <Preview spec={{ templateId: t.id, sizeId: square.id, variation, v: t.updatedAt }} size={square} />
            <div className="p-3">
              <div className="font-semibold text-sm text-navy group-hover:text-brand">{t.name}</div>
              <div className="text-xs text-slate-500">
                {categories.find((c) => c.id === t.category)?.name ?? t.category}
              </div>
            </div>
          </Link>
        </div>
      ))}
    </div>
  );
}
