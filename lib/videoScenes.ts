import { palette, type Brand } from "./config";
import { iconSvg } from "./icons";
import { fontFaceCss, logoFor } from "./render";

/**
 * The animated parts of a video, as HTML pages (1080×1920). Their CSS animations play in the editor's preview, and
 * the renderer steps them frame by frame (window.__seek) and screenshots each frame.
 * - intro / outro: the brand's animated logo (or its name when it has none) and facts on its dark colour.
 * - image: a photo or graphic with gentle motion and an optional caption card.
 * - overlay: just the caption card on a transparent page, laid over a video clip by ffmpeg.
 */
export const W = 1080;
export const H = 1920;

export type Motion = "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "none";
export type Fit = "cover" | "contain";

/** Editable layout of the intro and outro (all optional; 1 = the default size or spacing). */
export type Layout = { spacing?: number; textSize?: number; logoSize?: number; offset?: number; details?: boolean; socials?: boolean };
/** How the caption cards on scenes look. */
export type CaptionStyle = { size?: number; position?: "bottom" | "middle" | "top" };

export type ScenePage =
  | { part: "intro"; title: string; subtitle: string; duration: number; layout?: Layout }
  | { part: "outro"; title: string; cta: string; duration: number; layout?: Layout }
  | { part: "image"; src: string; fit: Fit; motion: Motion; headline: string; subtext: string; duration: number; caption?: CaptionStyle }
  | { part: "overlay"; headline: string; subtext: string; duration: number; previewVideo?: string; fit?: Fit; caption?: CaptionStyle };

const clamp = (n: number | undefined, min: number, max: number, dflt: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const lines = (s: string) => esc(s.trim()).replace(/\n/g, "<br>");

/** Keyframes shared by every part; each element sets its own delay and duration. */
const KEYFRAMES = `
@keyframes rise{from{opacity:0;transform:translateY(60px)}to{opacity:1;transform:none}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes reveal{from{opacity:0;clip-path:inset(0 100% 0 0);transform:scale(.94)}to{opacity:1;clip-path:inset(0 0 0 0);transform:none}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes growY{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes drift{from{transform:translate(0,0) scale(1)}to{transform:translate(-60px,40px) scale(1.12)}}
@keyframes drift2{from{transform:translate(0,0) scale(1.1)}to{transform:translate(50px,-50px) scale(1)}}
@keyframes zoom-in{from{transform:scale(1)}to{transform:scale(1.12)}}
@keyframes zoom-out{from{transform:scale(1.12)}to{transform:scale(1)}}
@keyframes pan-left{from{transform:scale(1.14) translateX(3%)}to{transform:scale(1.14) translateX(-3%)}}
@keyframes pan-right{from{transform:scale(1.14) translateX(-3%)}to{transform:scale(1.14) translateX(3%)}}
@keyframes soft-zoom{from{transform:scale(1)}to{transform:scale(1.04)}}
@keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}
`;

/** animation shorthand: name, start (s), length (s). */
const anim = (name: string, start: number, len: number, ease = "cubic-bezier(.2,.8,.2,1)") => `animation:${name} ${len}s ${ease} ${start}s both`;

function card(headline: string, subtext: string) {
  if (!headline.trim() && !subtext.trim()) return "";
  return `<div class="card" style="${anim("rise", 0.3, 0.7)}">
  <i class="bar" style="${anim("growY", 0.55, 0.5)}"></i>
  ${headline.trim() ? `<h2>${lines(headline)}</h2>` : ""}
  ${subtext.trim() ? `<p style="${anim("fade", 0.7, 0.6)}">${lines(subtext)}</p>` : ""}
</div>`;
}

function backdrop() {
  return `<div class="glow g1"></div><div class="glow g2"></div><div class="dots"></div>`;
}

/** The brand's logo for a dark background: the white version, the colour one turned white, or its name as a wordmark. */
function logo(brand: Brand, style: string) {
  const l = logoFor(brand, "dark");
  return l.src
    ? `<img class="logo${l.invert ? " invert" : ""}" src="${esc(l.src)}" alt="${esc(brand.name)}" style="${style}">`
    : `<div class="logo wordmark" style="${style}">${esc(brand.name)}</div>`;
}

export async function scenePage(brand: Brand, page: ScenePage, baseUrl: string): Promise<string> {
  const c = palette(brand);
  const info = brand.info;
  const str = (k: string) => (typeof info[k] === "string" ? (info[k] as string).trim() : "");
  // a font role as a CSS font-family (system fonts when the brand has none)
  const font = (role: string) => {
    const f = brand.fonts[role];
    return typeof f === "object" && f.family ? `"${f.family}",system-ui,sans-serif` : "system-ui,sans-serif";
  };
  const d = page.duration;
  let body = "";
  let transparent = false;
  const lay = page.part === "intro" || page.part === "outro" ? (page.layout ?? {}) : {};
  const cap = page.part === "image" || page.part === "overlay" ? (page.caption ?? {}) : {};
  const vars = [
    `--sp:${clamp(lay.spacing, 0.4, 2, 1)}`,
    `--ts:${clamp(lay.textSize, 0.6, 1.5, 1)}`,
    `--ls:${clamp(lay.logoSize, 0.5, 1.4, 1)}`,
    `--dy:${clamp(lay.offset, -400, 400, 0)}px`,
    `--cs:${clamp(cap.size, 0.7, 1.4, 1)}`,
  ].join(";");

  if (page.part === "intro") {
    body = `${backdrop()}
<div class="center intro">
  ${logo(brand, anim("reveal", 0.2, 1.1))}
  <i class="rule" style="${anim("grow", 1.0, 0.6)}"></i>
  ${page.title.trim() ? `<h1 style="${anim("rise", 1.2, 0.8)}">${lines(page.title)}</h1>` : ""}
  ${page.subtitle.trim() ? `<p class="sub" style="${anim("rise", 1.5, 0.8)}">${lines(page.subtitle)}</p>` : ""}
</div>
${lay.details === false || !(str("dates") || str("venue")) ? "" : `<div class="chip" style="${anim("rise", 1.8, 0.7)}">${esc([str("dates"), str("venue")].filter(Boolean).join("  ·  "))}</div>`}`;
  } else if (page.part === "outro") {
    const socials = (info.socials ?? []).filter((s) => s.icon !== "globe" && iconSvg(s.icon)).slice(0, 5);
    const facts = [str("dates"), [str("venue"), str("city")].filter(Boolean).join(", ")].filter(Boolean);
    const cta = page.cta.trim() || str("website");
    body = `${backdrop()}
<div class="center outro">
  ${logo(brand, anim("reveal", 0.1, 1.0))}
  ${page.title.trim() ? `<h1 style="${anim("rise", 0.7, 0.8)}">${lines(page.title)}</h1>` : ""}
  ${lay.details === false || !facts.length ? "" : `<p class="sub" style="${anim("rise", 1.0, 0.8)}">${facts.map(esc).join("<br>")}</p>`}
  ${cta ? `<div class="cta-wrap" style="${anim("rise", 1.3, 0.7)}"><div class="cta" style="animation:pulse 1.6s ease-in-out 2.2s infinite">${esc(cta)}</div></div>` : ""}
  ${lay.socials === false || !socials.length ? "" : `<div class="socials" style="${anim("fade", 1.7, 0.7)}">${socials.map((s) => `<span>${iconSvg(s.icon)}</span>`).join("")}</div>`}
</div>`;
  } else if (page.part === "image") {
    const media = `<img class="media" src="${esc(page.src)}" alt="" style="${page.motion === "none" ? "" : `animation:${page.motion} ${d}s linear 0s both`}">`;
    body =
      page.fit === "contain"
        ? `<img class="blur" src="${esc(page.src)}" alt=""><div class="shade"></div><div class="frame" style="animation:soft-zoom ${d}s linear 0s both"><img src="${esc(page.src)}" alt=""></div>`
        : media;
    body += card(page.headline, page.subtext);
  } else {
    transparent = !page.previewVideo;
    const video = page.previewVideo
      ? `<video class="media ${page.fit === "contain" ? "contain" : ""}" src="${esc(page.previewVideo)}" autoplay muted loop playsinline></video>`
      : "";
    body = video + card(page.headline, page.subtext);
  }
  const capPos = cap.position ?? "bottom";

  return `<!doctype html><html><head><meta charset="utf-8">
<base href="${baseUrl.replace(/\/$/, "")}/">
<style>
${await fontFaceCss(brand)}
${KEYFRAMES}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${transparent ? "transparent" : c.dark}}
body{position:relative;font-family:${font("body")};color:#fff;-webkit-font-smoothing:antialiased;${vars}}
.glow{position:absolute;border-radius:50%;filter:blur(120px);opacity:.55}
.g1{width:900px;height:900px;right:-300px;top:-200px;background:${c.secondary};animation:drift ${d}s linear both}
.g2{width:800px;height:800px;left:-320px;bottom:-200px;background:${c.accent};opacity:.35;animation:drift2 ${d}s linear both}
.dots{position:absolute;inset:0;background-image:radial-gradient(${c.light}33 2px,transparent 2.5px);background-size:44px 44px;mask-image:linear-gradient(to bottom,transparent,#000 30%,#000 70%,transparent)}
.center{position:absolute;left:0;right:0;top:var(--dy);bottom:calc(-1 * var(--dy));display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 90px}
.logo{width:calc(720px * var(--ls));height:auto;max-height:calc(420px * var(--ls));object-fit:contain}
.logo.invert{filter:brightness(0) invert(1)}
.wordmark{width:auto;max-width:100%;max-height:none;font-family:${font("heading")};font-weight:800;font-size:calc(120px * var(--ls));line-height:1.02;letter-spacing:-2px;overflow-wrap:anywhere}
.rule{display:block;width:220px;height:10px;border-radius:5px;background:${c.accent};margin:calc(80px * var(--sp)) 0 calc(76px * var(--sp));transform-origin:center}
h1{font-family:${font("display")};font-weight:800;font-size:calc(88px * var(--ts));line-height:1.08;letter-spacing:-1px}
.sub{font-weight:500;font-size:calc(42px * var(--ts));line-height:1.4;color:${c.light};margin-top:calc(40px * var(--sp))}
.outro h1{margin-top:calc(120px * var(--sp))}
.outro .sub{margin-top:calc(44px * var(--sp))}
.chip{position:absolute;left:50%;bottom:330px;translate:-50% 0;white-space:nowrap;font-family:${font("heading")};font-weight:600;font-size:calc(34px * var(--ts));padding:22px 44px;border-radius:999px;background:#ffffff14;border:2px solid #ffffff30}
.cta-wrap{margin-top:calc(100px * var(--sp))}
.cta{font-family:${font("heading")};font-weight:700;font-size:calc(46px * var(--ts));padding:28px 64px;border-radius:999px;background:${c.accent};color:${c.white ?? "#fff"};box-shadow:0 20px 60px ${c.accent}66}
.socials{display:flex;gap:36px;margin-top:calc(100px * var(--sp))}
.socials span{display:grid;place-items:center;width:88px;height:88px;border-radius:50%;background:#ffffff1a;color:#fff}
.socials svg{width:44px;height:44px}
.media{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.media.contain{object-fit:contain;background:${c.dark}}
.blur{position:absolute;inset:-80px;width:calc(100% + 160px);height:calc(100% + 160px);object-fit:cover;filter:blur(50px) saturate(1.2);transform:scale(1.1)}
.shade{position:absolute;inset:0;background:linear-gradient(${c.dark}55,${c.dark}99)}
.frame{position:absolute;inset:0;display:grid;place-items:center;padding:0 60px}
.frame img{width:100%;height:auto;max-height:1300px;object-fit:contain;border-radius:28px;box-shadow:0 40px 120px #0008}
.card{position:absolute;left:64px;right:64px;${capPos === "top" ? "top:380px" : capPos === "middle" ? "top:50%;translate:0 -50%" : "bottom:330px"};padding:44px 52px 46px 66px;border-radius:30px;background:${c.primary}eb;box-shadow:0 30px 80px #0007;overflow:hidden}
.card .bar{position:absolute;left:0;top:0;bottom:0;width:16px;background:${c.accent};transform-origin:top}
.card h2{font-family:${font("display")};font-weight:800;font-size:calc(62px * var(--cs));line-height:1.08;letter-spacing:-.5px}
.card p{font-weight:500;font-size:calc(38px * var(--cs));line-height:1.35;color:${c.light};margin-top:16px}
</style></head><body>
${body}
<script>
// Renderer: freeze every animation at time t (seconds) so frames are exact.
window.__seek = function (t) {
  document.getAnimations().forEach(function (a) { a.pause(); a.currentTime = t * 1000; });
  document.querySelectorAll("video").forEach(function (v) { v.pause(); });
};
window.__ready = Promise.all([document.fonts.ready].concat(Array.from(document.images).map(function (i) {
  return i.complete ? 0 : new Promise(function (r) { i.onload = i.onerror = r; });
})));
</script>
</body></html>`;
}
