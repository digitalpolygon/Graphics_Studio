import type { Size } from "./config";

/**
 * Social posts and blog posts are kept apart: each has its own sizes (a size with `kind: "blog"` in
 * config/settings.json is a blog size), its own Create page and its own list of posts.
 * Safe to import from client components (no Node APIs).
 */
export type PostKind = "social" | "blog";

export const kindOf = (x?: { kind?: string } | null): PostKind => (x?.kind === "blog" ? "blog" : "social");
export const sizesFor = <S extends Pick<Size, "kind">>(sizes: S[], kind: PostKind): S[] => sizes.filter((s) => kindOf(s) === kind);
/** Create page for each kind (posts open on their own kind's page). */
export const pageOf = (kind: PostKind) => (kind === "blog" ? "/blog" : "/generate");
