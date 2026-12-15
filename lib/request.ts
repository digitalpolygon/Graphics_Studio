import { findSize, type Size } from "./config";
import { getDesign, inlineOf } from "./designs";
import type { RenderInput } from "./render";
import type { BoundField, ElStyle as SlotStyle, PastedElement } from "./editStyles";

export type RenderRequest = {
  templateId?: string;
  /** Brand to render with when not rendering a saved design (unset = the active brand). */
  brand?: string;
  /** Render a saved design (its template or AI-written html/css). */
  designId?: string;
  data?: Record<string, unknown>;
  sizeId?: string;
  size?: Pick<Size, "width" | "height">;
  variation?: string;
  styles?: Record<string, SlotStyle>;
  /** Unsaved pasted elements from the canvas editor (otherwise the design's saved ones are used). */
  extras?: PastedElement[];
  fields?: BoundField[];
};

/** Origin the browser (and Playwright) should load assets from. */
export function originOf(req: Request) {
  return new URL(req.url).origin;
}

export async function toRenderInput(body: RenderRequest, req: Request): Promise<RenderInput> {
  let templateId = body.templateId ?? "";
  let inline: RenderInput["inline"];
  let data = body.data;
  let styles = body.styles;
  let extras = body.extras;
  let fields = body.fields;
  let brand = body.brand;
  if (body.designId) {
    const d = await getDesign(body.designId);
    if (!d?.body) throw new Error(`Design ${body.designId} has nothing to render yet`);
    inline = inlineOf(d);
    templateId = d.body.templateId ?? inline?.id ?? "";
    data = { ...d.body.data, ...(body.data ?? {}) };
    styles = body.styles ?? d.styles;
    extras = body.extras ?? d.extras;
    fields = body.fields ?? d.fields;
    brand = d.brand;
  }
  return {
    templateId,
    brand,
    inline,
    data,
    size: body.size ?? (await findSize(body.sizeId)),
    variation: body.variation ?? "light",
    styles,
    extras,
    fields,
    baseUrl: originOf(req),
  };
}
