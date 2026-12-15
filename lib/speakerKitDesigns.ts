import type { Kind, KitTemplate } from "./speakerKit";

/**
 * Built-in speaker kit templates. They suit any brand: the logo, colours, fonts and facts come from the active brand.
 *
 * Every page is `<div class="page l-<layout> cover|inner">frame + layout</div>` inside the brand canvas, so the base.css
 * helpers (.bg-wash, .bg-texture, .bg-glow) and theme roles (--bg, --ink, --ink-accent, --text, --muted, --accent,
 * --footer … from the brand) all apply, and Light/Dark come from the brand themes. Elements with class `t` are the
 * speaker's content: hidden in "background only" exports and turned into editable text in the PowerPoint and Word
 * downloads (lib/speakerKitOffice.ts).
 * Handlebars values: {{title}} {{speaker}} {{role}} {{n}} (page number), {{place}} (venue, city), {{kit.*}} (logo
 * sources, see brandLogos in lib/merchBrand.ts: a missing logo becomes the brand name as text) and {{brand.*}}.
 *
 * One grid and type scale for every template. Slides (1920 × 1080): 120 px side margins, logo at top 88, content from
 * 112, footer 56 from the bottom; the display font for titles, the heading font for labels and names, the body font for text.
 */

// the main logo: colour on Light, white on Dark and on brand panels
const LOGO = `<header class="logo"><img class="lg c" src="{{kit.logoColor}}" alt="{{brand.name}}"><img class="lg w" src="{{kit.logoWhite}}" alt=""></header>`;
const MARK = `<span class="mk"><img class="mki c" src="{{kit.markColor}}" alt=""><img class="mki w" src="{{kit.markWhite}}" alt=""></span>`;
const FOOT = `<footer class="foot">${MARK}<span class="ev">{{brand.name}}</span><span class="num t">{{n}}</span></footer>`;
const SITE = `{{#if brand.info.website}} · {{brand.info.website}}{{/if}}`;

const CODE = `<span class="c">// Small, pure functions are easy to test</span>
<span class="k">export function</span> <span class="f">slugify</span>(title: <span class="k">string</span>): <span class="k">string</span> {
  <span class="k">return</span> title
    .<span class="f">toLowerCase</span>()
    .<span class="f">replace</span>(<span class="a">/[^a-z0-9]+/g</span>, <span class="a">"-"</span>)
    .<span class="f">replace</span>(<span class="a">/^-|-$/g</span>, <span class="a">""</span>);
}

<span class="f">slugify</span>(<span class="a">"Hello, World!"</span>); <span class="c">// "hello-world"</span>`;

/** Layout markup per kind, shared by all templates of that kind. */
export const LAYOUTS: Record<Kind, Record<string, string>> = {
  deck: {
    title: `${LOGO}
<main class="cover-main"><p class="kicker t">Session · Track name</p><h1 class="title t">{{rich title}}</h1><span class="rule"></span>
<div class="who t"><b>{{speaker}}</b><span>{{role}}</span></div></main>
<p class="meta">{{brand.name}}${SITE}</p>`,
    speaker: `<section class="body about"><div class="photo t"><span>Your photo</span></div>
<div class="bio"><p class="kicker t">About the speaker</p><h2 class="h t">{{speaker}}</h2><p class="role t">{{role}}</p><span class="rule"></span>
<ul class="bullets t"><li>What you work on today</li><li>Projects or communities you contribute to</li><li>One fun fact</li></ul>
<p class="handles t">@yourhandle · yourwebsite.com</p></div></section>${FOOT}`,
    agenda: `<section class="body"><p class="kicker t">Agenda</p><h2 class="h t">What we'll cover</h2><span class="rule"></span>
<ol class="agenda t"><li><b>01</b><span>Why this matters</span></li><li><b>02</b><span>How it works</span></li><li><b>03</b><span>Live demo</span></li><li><b>04</b><span>Lessons learned and Q&amp;A</span></li></ol></section>${FOOT}`,
    section: `${LOGO}
<main class="sec"><p class="sec-num t">01</p><div class="sec-text"><h2 class="sec-title t">Section title</h2><span class="rule"></span><p class="sec-sub t">One line on what this part of the talk covers</p></div></main>`,
    content: `<section class="body"><h2 class="h t">Slide title in sentence case</h2><span class="rule"></span>
<ul class="bullets t"><li>One idea per slide</li><li>Three to five short points</li><li>Text at 24 pt or larger, so the back row can read it</li><li>Highlight the <span class="hl">key word</span> in the accent colour</li></ul></section>${FOOT}`,
    split: `<section class="body split"><div class="split-text"><h2 class="h t">Text and image</h2><span class="rule"></span>
<p class="lead t">Pair a short explanation with a screenshot, diagram or photo. Keep the text to two or three sentences.</p></div>
<div class="figure t"><span>Screenshot or diagram</span></div></section>${FOOT}`,
    code: `<section class="body"><h2 class="h t">Code example</h2><span class="rule"></span>
<pre class="code t">${CODE}</pre><p class="caption t">src/slugify.ts</p></section>${FOOT}`,
    statement: `<section class="body stmt"><p class="big t">“One clear message the audience <span class="hl">remembers</span>.”</p><span class="rule"></span>
<p class="cite t">Your key message, a quote or a big number</p></section>${FOOT}`,
    thanks: `${LOGO}
<main class="thx"><h2 class="thx-title t">Thank <span class="hl">you</span></h2><p class="thx-q t">Questions?</p><span class="rule"></span>
<div class="who t"><b>{{speaker}}</b><span>@yourhandle · yourwebsite.com</span></div></main>
<p class="meta">Share your feedback · {{brand.name}}${SITE}</p>`,
  },
  doc: {
    cover: `${LOGO}
<main class="cover-main"><p class="kicker t">Session documentation</p><h1 class="title t">{{rich title}}</h1><span class="rule"></span>
<p class="sub t">A short subtitle that says what readers will learn</p><div class="who t"><b>{{speaker}}</b><span>{{role}}</span></div></main>
<p class="meta">{{brand.name}}${SITE}</p>`,
    contents: `<header class="head">${MARK}<span>{{brand.name}}</span><em class="t">Session documentation</em></header>
<section class="body"><h2 class="h t">Contents</h2><span class="rule"></span>
<ol class="toc t"><li><b>1</b><span>Introduction</span><i></i><em>3</em></li><li><b>2</b><span>Before you start</span><i></i><em>4</em></li><li><b>3</b><span>Installation and configuration</span><i></i><em>5</em></li><li><b>4</b><span>Building the feature</span><i></i><em>7</em></li><li><b>5</b><span>Testing and deployment</span><i></i><em>9</em></li><li><b>6</b><span>Resources</span><i></i><em>11</em></li></ol></section>${FOOT}`,
    body: `<header class="head">${MARK}<span>{{brand.name}}</span><em class="t">Session documentation</em></header>
<section class="body"><p class="eyebrow t">Chapter 1</p><h2 class="h t">Introduction</h2><span class="rule"></span>
<div class="prose t"><p>Open with the problem your session solves and who it is for. Keep paragraphs short: three or four sentences each, in plain language.</p>
<p>Explain the approach before the details, so readers know where they are heading. Link to the slides and the recording where they help.</p>
<h3>Before you start</h3><ul><li>The tools and versions readers need</li><li>Access to the example project or data</li><li>About 30 minutes</li></ul>
<div class="note"><b>Tip</b> Use this box for tips, warnings and things people often miss.</div>
<p>Close each chapter with what the reader has achieved and what comes next.</p></div></section>${FOOT}`,
    figure: `<header class="head">${MARK}<span>{{brand.name}}</span><em class="t">Session documentation</em></header>
<section class="body"><p class="eyebrow t">Chapter 3</p><h2 class="h t">Installation and configuration</h2><span class="rule"></span>
<div class="prose t"><p>Get the example project and start it locally:</p></div>
<pre class="code t"><span class="c"># clone and run the example</span>
git clone https://example.com/your-project.git
cd your-project
npm install
npm run dev</pre>
<figure class="fig t"><div class="shot"><span>Screenshot</span></div><figcaption>Figure 1 · The settings page</figcaption></figure>
<table class="tbl t"><thead><tr><th>Setting</th><th>Default</th><th>Description</th></tr></thead><tbody><tr><td>Cache lifetime</td><td>3600</td><td>Seconds before results are rebuilt</td></tr><tr><td>Batch size</td><td>50</td><td>Items processed per run</td></tr></tbody></table>
<p class="tcap t">Table 1 · Configuration options</p></section>${FOOT}`,
    back: `${LOGO}
<main class="back-main"><h2 class="h t">About the author</h2><span class="rule"></span>
<p class="bio t">A short biography in the third person: what you do, what you work on and where people can find you.</p>
<div class="who t"><b>{{speaker}}</b><span>{{role}}</span><span>@yourhandle · yourwebsite.com</span></div>
<div class="links t"><b>Slides, code and recording</b><span>example.com/your-project</span></div></main>
<p class="meta">Presented at {{brand.name}}{{#if brand.info.dates}} · {{brand.info.dates}}{{/if}}{{#if place}} · {{place}}{{/if}}</p>`,
  },
};

/* ---------------------------------------------------------------- shared styles per kind */

const MONO = `ui-monospace,"SF Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace`;

/**
 * The logo and the small mark (both kinds), each as a colour and a white image: colour on Light, white on Dark. A logo
 * can be any shape, so the logo is held to a maximum height and the mark sized by its height.
 */
const MARKS = `.lg{display:block;width:100%;height:auto;max-height:var(--logo-max-h);object-fit:contain;object-position:left center}
.lg.w,.mki.w{display:none}
[data-theme="dark"] .lg.c,[data-theme="dark"] .mki.c{display:none}[data-theme="dark"] .lg.w,[data-theme="dark"] .mki.w{display:block}
img[src$="#white"]{filter:brightness(0) invert(1)}
svg.brand-wordmark-svg{overflow:visible}
.mk{display:block;height:var(--mk-h,24px)}.mki{display:block;height:100%;width:auto;max-width:none;object-fit:contain}`;

/** Puts the white logo or mark on a brand panel, whatever the theme. */
const WHITE_ON_PANEL = (sel: string) => `${sel} .lg.c,${sel} .mki.c{display:none}${sel} .lg.w,${sel} .mki.w{display:block}`;
/** A large mark used as artwork (watermarks, spotlights): sized by its width. */
const BIG_MARK = (sel: string) => `${sel}.mk,${sel} .mk{height:auto}${sel} .mki{width:100%;height:auto;max-height:100%}`;

/** The grid and type scale every deck template starts from (1920 × 1080). */
const DECK_BASE = `${MARKS}
.page{position:absolute;inset:0;overflow:hidden;color:var(--text);font-family:var(--f-body)}
.logo{position:absolute;left:120px;top:88px;width:var(--logo-w,300px);--logo-max-h:150px}
.kicker{font:700 22px/1.2 var(--f-heading);letter-spacing:.18em;text-transform:uppercase;color:var(--ink-alt)}
.rule{--rule-w:120px;height:8px;margin:32px 0}
.title{margin-top:22px;font:800 92px/1.06 var(--f-display);letter-spacing:-.02em;color:var(--ink)}
.h{font:800 60px/1.12 var(--f-display);letter-spacing:-.015em;color:var(--ink)}
.kicker+.h{margin-top:18px}
.who b{display:block;font:700 36px/1.25 var(--f-heading);color:var(--ink)}
.who span{display:block;margin-top:8px;font:500 26px/1.4 var(--f-body);color:var(--muted)}
.meta{position:absolute;left:120px;bottom:64px;font:600 20px/1.2 var(--f-heading);letter-spacing:.02em;color:var(--muted)}
.cover-main{position:absolute;left:120px;top:340px;width:1080px}
.body{position:absolute;inset:112px 120px 168px 120px;display:flex;flex-direction:column}
.foot{position:absolute;left:120px;right:120px;bottom:56px;height:28px;display:flex;align-items:center;gap:14px;font:600 18px/1 var(--f-heading);letter-spacing:.02em;color:var(--muted)}
.foot .mk{--mk-h:28px}.foot .num{margin-left:auto;font:700 18px/1 var(--f-heading);color:var(--ink)}
.lead{font:400 34px/1.5 var(--f-body);color:var(--text)}
.bullets{list-style:none;display:flex;flex-direction:column;gap:28px;font:500 36px/1.35 var(--f-body);color:var(--text)}
.bullets li{position:relative;padding-left:48px}
.bullets li::before{content:"";position:absolute;left:0;top:.45em;width:16px;height:16px;border-radius:50%;background:var(--accent)}
.about{flex-direction:row;align-items:center;gap:104px}
.photo{flex:none;width:460px;height:460px;border-radius:50%;display:grid;place-items:center;border:10px solid var(--accent);
  background:repeating-linear-gradient(45deg,var(--bg-2) 0 16px,var(--bg) 16px 32px);font:600 24px/1 var(--f-heading);color:var(--muted)}
.bio .h{margin-top:18px}.bio .role{margin-top:12px;font:500 30px/1.35 var(--f-body);color:var(--muted)}
.bio .bullets{font-size:32px;gap:18px}.bio .handles{margin-top:36px;font:600 24px/1.2 var(--f-heading);color:var(--ink-alt)}
.agenda{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:32px 48px;margin-top:8px}
.agenda li{display:flex;align-items:center;gap:32px;padding:36px 40px;border-radius:20px;background:var(--surface);border:2px solid var(--surface-border)}
.agenda b{font:800 60px/1 var(--f-display);color:var(--ink-accent)}
.agenda span{font:600 34px/1.25 var(--f-heading);color:var(--surface-ink)}
.sec{position:absolute;left:120px;right:120px;top:0;bottom:0;display:flex;align-items:center;gap:72px}
.sec-num{font:800 280px/1 var(--f-display);letter-spacing:-.04em;color:var(--ink-accent)}
.sec-title{font:800 92px/1.06 var(--f-display);letter-spacing:-.02em;color:var(--ink)}
.sec-sub{font:400 34px/1.45 var(--f-body);color:var(--muted)}
.split{flex-direction:row;align-items:center;gap:96px}
.split-text{flex:1}
.figure{flex:none;width:860px;height:600px;border-radius:20px;display:grid;place-items:center;border:2px solid var(--surface-border);
  background:repeating-linear-gradient(45deg,var(--bg-2) 0 16px,var(--bg) 16px 32px);font:600 26px/1 var(--f-heading);color:var(--muted)}
.code{padding:44px 52px;border-radius:20px;background:var(--c-dark);color:var(--c-light);font:500 28px/1.5 ${MONO};white-space:pre;overflow:hidden;
  border:2px solid color-mix(in srgb,var(--c-secondary) 25%,transparent)}
.code .k{color:color-mix(in srgb,var(--c-accent) 80%,#fff)}.code .f{color:color-mix(in srgb,var(--c-secondary) 55%,#fff)}.code .c{color:color-mix(in srgb,var(--c-muted) 70%,#fff)}.code .a{color:color-mix(in srgb,var(--c-accent) 45%,#fff)}
.caption{margin-top:20px;font:500 22px/1.2 ${MONO};color:var(--muted)}
.stmt{justify-content:center;align-items:flex-start;padding-right:240px}
.big{font:800 100px/1.12 var(--f-display);letter-spacing:-.02em;color:var(--ink)}
.cite{font:400 34px/1.45 var(--f-body);color:var(--muted)}
.thx{position:absolute;left:120px;top:330px;width:1100px}
.thx-title{font:800 160px/1 var(--f-display);letter-spacing:-.03em;color:var(--ink)}
.thx-q{margin-top:20px;font:700 52px/1.15 var(--f-heading);color:var(--ink-alt)}`;

/** The grid and type scale every documentation template starts from (A4, 793 × 1122). */
const DOC_BASE = `${MARKS}
.page{position:absolute;inset:0;overflow:hidden;color:var(--text);font-family:var(--f-body)}
.logo{position:absolute;left:64px;top:56px;width:var(--logo-w,210px);--logo-max-h:100px}
.kicker,.eyebrow{font:700 12px/1.2 var(--f-heading);letter-spacing:.18em;text-transform:uppercase;color:var(--ink-alt)}
.rule{--rule-w:64px;height:5px;margin:18px 0 22px}
.cover-main{position:absolute;left:64px;right:64px;top:380px}
.title{margin-top:14px;font:800 50px/1.08 var(--f-display);letter-spacing:-.02em;color:var(--ink)}
.sub{font:400 18px/1.5 var(--f-body);color:var(--muted)}
.who{margin-top:44px}.who b{display:block;font:700 19px/1.3 var(--f-heading);color:var(--ink)}
.who span{display:block;margin-top:3px;font:500 14px/1.5 var(--f-body);color:var(--muted)}
.meta{position:absolute;left:64px;right:64px;bottom:48px;font:600 11px/1.4 var(--f-heading);letter-spacing:.02em;color:var(--muted)}
.head{position:absolute;left:64px;right:64px;top:40px;display:flex;align-items:center;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--surface-border);
  font:600 11px/1 var(--f-heading);color:var(--muted)}
.head .mk{--mk-h:16px}.head em{margin-left:auto;font-style:normal}
.body{position:absolute;inset:104px 64px 84px 64px}
.foot{position:absolute;left:64px;right:64px;bottom:36px;display:flex;align-items:center;gap:10px;font:600 10px/1 var(--f-heading);color:var(--muted)}
.foot .mk{--mk-h:14px}.foot .num{margin-left:auto;font:700 12px/1 var(--f-heading);color:var(--ink)}
.h{margin-top:10px;font:800 30px/1.18 var(--f-display);letter-spacing:-.01em;color:var(--ink)}
.prose{font:400 14px/1.65 var(--f-body);color:var(--text)}
.prose p{margin-bottom:12px}.prose h3{margin:22px 0 8px;font:700 17px/1.3 var(--f-heading);color:var(--ink)}
.prose ul{margin:0 0 14px 20px}.prose li{margin-bottom:4px}.prose li::marker{color:var(--accent)}
.note{margin:18px 0;padding:14px 18px;border-radius:10px;background:var(--surface);border:1px solid var(--surface-border);border-left:5px solid var(--accent);color:var(--surface-ink)}
.note b{margin-right:6px;color:var(--ink-accent)}
.toc{list-style:none;margin-top:10px}
.toc li{display:flex;align-items:baseline;gap:16px;padding:16px 0;border-bottom:1px solid var(--surface-border);font:500 16px/1.3 var(--f-body);color:var(--text)}
.toc b{width:30px;font:800 20px/1 var(--f-display);color:var(--ink-accent)}.toc i{flex:1}.toc em{font:700 14px/1 var(--f-heading);font-style:normal;color:var(--ink)}
.code{margin:6px 0 20px;padding:18px 22px;border-radius:10px;background:var(--c-dark);color:var(--c-light);font:500 13px/1.6 ${MONO};white-space:pre;overflow:hidden}
.code .c{color:color-mix(in srgb,var(--c-muted) 70%,#fff)}
.fig{margin:0 0 20px}.shot{height:240px;border-radius:10px;display:grid;place-items:center;border:1px solid var(--surface-border);
  background:repeating-linear-gradient(45deg,var(--bg-2) 0 10px,var(--bg) 10px 20px);font:600 14px/1 var(--f-heading);color:var(--muted)}
figcaption,.tcap{margin-top:8px;font:500 12px/1.4 var(--f-body);color:var(--muted)}
.tbl{width:100%;border-collapse:collapse;font:400 13px/1.4 var(--f-body);color:var(--text)}
.tbl th{padding:9px 12px;text-align:left;font:700 12px/1.3 var(--f-heading);background:var(--c-primary);color:#fff}
.tbl td{padding:9px 12px;border-bottom:1px solid var(--surface-border)}
.back-main{position:absolute;left:64px;right:64px;top:300px}
.bio{font:400 16px/1.65 var(--f-body);color:var(--text)}
.links{margin-top:36px;padding:18px 22px;border-radius:10px;background:var(--surface);border:1px solid var(--surface-border)}
.links b{display:block;font:700 13px/1.3 var(--f-heading);color:var(--surface-ink)}.links span{display:block;margin-top:4px;font:500 13px/1.4 var(--f-body);color:var(--ink-alt)}`;

/** On Dark, code blocks and table headers step off the dark background. */
const DARK = `[data-theme="dark"] .code{background:color-mix(in srgb,var(--c-dark) 70%,#000)}[data-theme="dark"] .tbl th{background:var(--c-secondary)}`;

export const KIT_BASE: Record<Kind, string> = { deck: `${DECK_BASE}\n${DARK}`, doc: `${DOC_BASE}\n${DARK}` };

/** A brand texture in one colour, for panels and blocks. */
const texture = (pattern: "network" | "particles", color: string, opacity: number, size = 220) =>
  `background:${color};opacity:${opacity};-webkit-mask:url(assets/backgrounds/patterns/${pattern}.svg) 0 0/${size}px ${size}px repeat;mask:url(assets/backgrounds/patterns/${pattern}.svg) 0 0/${size}px ${size}px repeat`;

/** Rings and a gradient bar in the accent colours: the corner artwork of the Signature templates. */
const RINGS = `<i class="ring r1"></i><i class="ring r2"></i>`;
const RINGS_CSS = `.ring{position:absolute;border-radius:50%;border-style:solid;border-color:var(--accent);pointer-events:none}
.ring.r2{border-color:var(--accent-2)}
.sbar{position:absolute;left:0;bottom:0;height:var(--sbar-h,20px);width:var(--sbar-w,40%);background:linear-gradient(90deg,var(--accent),var(--accent-2));border-radius:0 999px 999px 0}`;

export const BUILT_IN: KitTemplate[] = [
  /* ---------------------------------------------------------------- presentations */
  {
    id: "deck-signature",
    kind: "deck",
    name: "Signature",
    description: "The brand's own look: accent rings in the corner, brand glows and the network texture, as on the social posts.",
    best: "Most talks and keynotes",
    frames: {
      cover: `<div class="bg-wash"></div><div class="bg-texture tx-network fade-tr"></div><div class="bg-glow" style="right:-8%;top:-24%"></div><div class="bg-glow warm" style="left:-10%;bottom:-30%"></div>${RINGS}<i class="sbar"></i>`,
      inner: `<div class="bg-wash"></div><div class="bg-texture tx-network fade-tr" style="--tx-opacity:.5"></div>${RINGS}`,
    },
    css: `${RINGS_CSS}
.cover .r1{right:-300px;top:-300px;width:820px;height:820px;border-width:44px}.cover .r2{right:-140px;top:-140px;width:500px;height:500px;border-width:16px}
.cover .sbar{--sbar-w:760px;--sbar-h:24px}
.cover .meta{left:auto;right:120px;bottom:150px}
.inner .r1{right:-170px;top:-170px;width:380px;height:380px;border-width:22px}.inner .r2{right:-90px;top:-90px;width:220px;height:220px;border-width:8px}
.inner .body{top:140px}`,
  },
  {
    id: "deck-horizon",
    kind: "deck",
    name: "Horizon",
    description: "Centred titles over a soft particle texture, with a solid brand bar and gradient edge along the bottom of every slide.",
    best: "Panels, case studies and business talks",
    frames: {
      cover: `<div class="bg-wash"></div><div class="bg-texture tx-particles fade-edges" style="--tx-opacity:.55"></div><div class="bg-glow" style="left:30%;top:40%;--glow-size:70cqmin"></div><div class="band"></div>`,
      inner: `<div class="bg-wash"></div><div class="topline"></div><div class="band"></div>`,
    },
    css: `.band{position:absolute;left:0;right:0;bottom:0;height:96px;background:var(--footer)}
.band::before{content:"";position:absolute;left:0;right:0;top:0;height:8px;background:linear-gradient(90deg,var(--c-accent),color-mix(in srgb,var(--c-accent) 55%,#fff) 40%,var(--c-secondary) 70%,var(--c-primary))}
.cover .logo{left:50%;transform:translateX(-50%);top:80px;--logo-w:280px}
.cover .lg{object-position:center}
.cover .cover-main,.l-thanks .thx{left:200px;right:200px;width:auto;text-align:center;display:flex;flex-direction:column;align-items:center}
.cover .cover-main{top:360px}
.cover .rule{margin-inline:auto}
.cover .meta{left:0;right:0;bottom:0;height:96px;display:flex;align-items:center;justify-content:center;padding-top:8px;color:var(--on-footer)}
.l-section .logo{display:none}
.l-section .sec{flex-direction:column;justify-content:center;gap:8px;text-align:center;bottom:96px}
.l-section .sec-num{font-size:200px}.l-section .rule{margin-inline:auto}
.l-thanks .thx{top:330px}
.topline{position:absolute;left:0;right:0;top:0;height:12px;background:var(--accent)}
.inner .body{bottom:184px}
.foot{left:0;right:0;bottom:0;height:96px;padding:8px 120px 0;color:var(--on-footer)}
${WHITE_ON_PANEL(".foot")}
.foot .num{color:var(--on-footer)}`,
  },
  {
    id: "deck-panel",
    kind: "deck",
    name: "Brand panel",
    description: "A bold colour panel holds the logo and section numbers; content slides keep a slim brand stripe.",
    best: "Workshops and step-by-step talks",
    frames: {
      cover: `<div class="bg-wash"></div><div class="panel"><div class="ptx"></div><div class="wm">${MARK}</div></div>`,
      inner: `<div class="bg-wash"></div><div class="stripe"></div><span class="corner">${MARK}</span>`,
    },
    css: `.panel{position:absolute;left:0;top:0;bottom:0;width:700px;background:var(--c-primary);overflow:hidden}
[data-theme="dark"] .panel{background:var(--c-secondary)}
.ptx{position:absolute;inset:0;${texture("network", "#fff", 0.1, 260)}}
.panel .wm{position:absolute;right:-140px;bottom:-70px;width:500px;opacity:.12}
${BIG_MARK(".panel .wm")}
${WHITE_ON_PANEL(".panel")}
${WHITE_ON_PANEL(".cover .logo")}
.cover .logo{left:96px;top:88px;--logo-w:340px}
.cover .cover-main{left:800px;top:320px;width:1000px}.cover .title{font-size:84px}
.cover .meta{left:800px}
.l-section .logo{display:none}
.l-section .sec{left:0;gap:0}
.l-section .sec-num{width:700px;text-align:center;color:#fff;font-size:300px}
.l-section .sec-text{padding-left:100px;width:1100px}
.l-thanks .thx{left:800px;top:310px;width:1000px}.l-thanks .thx-title{font-size:144px}
.stripe{position:absolute;left:0;top:0;bottom:0;width:24px;background:linear-gradient(var(--c-primary) 0 62%,var(--c-accent) 62%)}
[data-theme="dark"] .stripe{background:linear-gradient(var(--c-secondary) 0 62%,var(--c-accent) 62%)}
.corner{position:absolute;right:120px;top:96px}.corner .mk{--mk-h:48px}.corner .mki{margin-left:auto}`,
  },
  {
    id: "deck-spotlight",
    kind: "deck",
    name: "Spotlight",
    description: "A big accent-colour spotlight with the brand mark on the covers and a quarter circle on every content slide.",
    best: "Keynotes and inspiring talks",
    frames: {
      cover: `<div class="bg-wash"></div><div class="bg-texture tx-particles fade-tl" style="--tx-opacity:.6"></div><div class="spot"><div class="ring"></div><span class="spot-mark">${MARK}</span></div>`,
      section: `<div class="bg-wash"></div><div class="spot"><div class="ring"></div></div>`,
      inner: `<div class="bg-wash"></div><div class="quarter"></div>`,
    },
    css: `.spot{position:absolute;left:1210px;top:150px;width:780px;height:780px;border-radius:50%;background:radial-gradient(circle at 35% 30%,color-mix(in srgb,var(--c-accent) 70%,#fff),var(--c-accent) 60%)}
.ring{position:absolute;inset:-56px;border-radius:50%;border:3px solid color-mix(in srgb,var(--c-accent) 40%,transparent)}
.spot-mark{position:absolute;left:50%;top:50%;width:340px;height:340px;transform:translate(-50%,-50%);display:grid;place-items:center}
${BIG_MARK(".spot-mark")}
${WHITE_ON_PANEL(".spot-mark")}
.cover .cover-main{width:980px}
.l-section .logo{display:none}
.l-section .sec{gap:0}.l-section .sec-num{position:absolute;left:1090px;width:780px;text-align:center;color:#fff;top:390px}
.l-section .sec-text{width:960px}
.l-thanks .thx{width:1000px}
.quarter{position:absolute;right:-150px;top:-150px;width:300px;height:300px;border-radius:50%;background:var(--accent)}
.inner .h{max-width:1400px}`,
  },
  {
    id: "deck-frame",
    kind: "deck",
    name: "Frame",
    description: "Every slide sits on a rounded card with an accent tab, framed by a soft brand tint. Calm and tidy.",
    best: "Tutorials and how-to sessions",
    frames: {
      cover: `<div class="tint"></div><div class="card"><div class="bg-texture tx-network fade-br"></div><div class="bg-glow" style="right:-12%;bottom:-30%"></div></div><i class="tab"></i>`,
      inner: `<div class="tint"></div><div class="card"></div><i class="tab"></i>`,
    },
    css: `.tint{position:absolute;inset:0;background:var(--bg-2)}
.card{position:absolute;inset:40px;border-radius:32px;background:var(--bg);overflow:hidden;border:2px solid var(--surface-border)}
.tab{position:absolute;left:120px;top:40px;width:160px;height:12px;border-radius:0 0 8px 8px;background:var(--accent)}
.logo{top:96px}
.cover .meta{left:auto;right:120px;bottom:88px}
.foot{bottom:80px}
.inner .body{top:124px;bottom:176px}`,
  },
  {
    id: "deck-geometric",
    kind: "deck",
    name: "Geometric",
    description: "Bold diagonal blocks in the brand colours cut across the corners. Energetic and modern.",
    best: "Product launches and demos",
    frames: {
      cover: `<div class="bg-wash"></div><div class="g g1"></div><div class="g g2"></div><div class="g g3"></div><div class="g g4"></div>`,
      section: `<div class="bg-wash"></div><div class="slab"></div><div class="g g2"></div>`,
      inner: `<div class="bg-wash"></div><div class="g c1"></div><div class="g c2"></div>`,
    },
    css: `.g{position:absolute}
.g1{right:0;bottom:0;width:820px;height:560px;background:var(--c-accent);clip-path:polygon(100% 18%,100% 100%,30% 100%)}
.g2{right:0;bottom:0;width:820px;height:560px;background:var(--c-secondary);clip-path:polygon(100% 52%,100% 100%,62% 100%)}
.g3{right:0;top:0;width:420px;height:300px;background:var(--c-primary);clip-path:polygon(30% 0,100% 0,100% 64%)}
[data-theme="dark"] .g3{background:var(--c-light)}
.g4{left:0;bottom:0;width:240px;height:150px;background:color-mix(in srgb,var(--c-accent) 60%,#fff);clip-path:polygon(0 0,100% 100%,0 100%);opacity:.9}
.cover .meta{left:120px;bottom:200px}
.l-section .logo{display:none}
.slab{position:absolute;left:0;top:0;bottom:0;width:760px;background:var(--c-primary);clip-path:polygon(0 0,100% 0,78% 100%,0 100%)}
[data-theme="dark"] .slab{background:var(--c-secondary)}
.l-section .sec{left:0;gap:0}.l-section .sec-num{width:620px;text-align:center;color:#fff}
.l-section .sec-text{padding-left:160px;width:1100px}
.c1{right:0;top:0;width:300px;height:180px;background:var(--c-accent);clip-path:polygon(25% 0,100% 0,100% 100%)}
.c2{right:0;top:0;width:300px;height:180px;background:var(--c-secondary);clip-path:polygon(70% 0,100% 0,100% 55%)}`,
  },
  {
    id: "deck-minimal",
    kind: "deck",
    name: "Minimal",
    description: "Lots of space, a thin accent edge and a quiet dotted corner. Lets screenshots and code do the talking.",
    best: "Technical deep dives and live coding",
    frames: {
      cover: `<div class="edge"></div><div class="bg-dots dots"></div><div class="wm">${MARK}</div>`,
      inner: `<div class="edge"></div>`,
    },
    css: `.canvas{background:var(--bg)}
.edge{position:absolute;left:0;top:0;bottom:0;width:12px;background:var(--accent)}
.dots{right:0;top:0;width:620px;height:420px}
.wm{position:absolute;right:120px;bottom:-140px;width:460px;opacity:.07}
${BIG_MARK(".wm")}
.cover .logo{--logo-w:260px}
.l-section .logo{display:none}
.l-section .sec{gap:56px}.l-section .sec-num{font-size:220px;color:var(--ink-alt)}
.rule{--rule-w:88px;height:6px}
.bullets li::before{width:14px;height:14px;border-radius:3px;top:.48em}
.agenda li{background:none;border:0;border-left:6px solid var(--accent);border-radius:0;padding:20px 36px}
.foot .ev{display:none}`,
  },

  /* ---------------------------------------------------------------- documentation */
  {
    id: "doc-signature",
    kind: "doc",
    name: "Signature",
    description: "Accent rings, glows and the network texture on the covers, with a branded running header on every page.",
    best: "Handouts and session guides",
    frames: {
      cover: `<div class="bg-wash"></div><div class="bg-texture tx-network fade-tr"></div><div class="bg-glow" style="right:-20%;top:-10%"></div>${RINGS}<i class="sbar"></i>`,
      inner: `<div class="bg-wash"></div><i class="sbar"></i>`,
    },
    css: `${RINGS_CSS}
.cover .r1{right:-170px;top:-170px;width:460px;height:460px;border-width:26px}.cover .r2{right:-80px;top:-80px;width:280px;height:280px;border-width:9px}
.cover .sbar{--sbar-w:420px;--sbar-h:14px}
.cover .meta{bottom:96px}
.inner .sbar{left:auto;right:0;--sbar-w:200px;--sbar-h:6px;border-radius:999px 0 0 999px}`,
  },
  {
    id: "doc-editorial",
    kind: "doc",
    name: "Editorial",
    description: "A deep brand block on the cover and a side rail with the brand name on every page, like a magazine.",
    best: "Long guides and reports",
    frames: {
      cover: `<div class="bg-wash"></div><div class="block"><div class="btx"></div></div>`,
      inner: `<div class="bg-wash"></div><div class="rail"><span>{{brand.name}}</span></div>`,
    },
    css: `.block{position:absolute;left:0;right:0;top:0;height:540px;background:var(--c-primary);overflow:hidden}
[data-theme="dark"] .block{background:color-mix(in srgb,var(--c-dark) 70%,#000)}
.block::after{content:"";position:absolute;left:0;right:0;bottom:0;height:8px;background:var(--c-accent)}
.btx{position:absolute;inset:0;${texture("network", "#fff", 0.1, 170)}}
${WHITE_ON_PANEL(".cover .logo")}
.cover .logo{--logo-w:240px}
.l-cover .cover-main{top:600px}
.l-back .back-main{top:600px}
.rail{position:absolute;left:0;top:0;bottom:0;width:44px;background:var(--c-primary)}
[data-theme="dark"] .rail{background:color-mix(in srgb,var(--c-dark) 70%,#000)}
.rail span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-90deg);white-space:nowrap;font:700 11px/1 var(--f-heading);letter-spacing:.3em;text-transform:uppercase;color:#fff;opacity:.85}
.inner .head,.inner .body,.inner .foot{left:96px}
.eyebrow{font:800 36px/1 var(--f-display);letter-spacing:-.01em;text-transform:none;color:var(--ink-accent)}`,
  },
  {
    id: "doc-minimal",
    kind: "doc",
    name: "Minimal",
    description: "Hairline header and footer, an accent edge and a large quiet brand mark. Prints well in black and white.",
    best: "Technical documentation and API guides",
    frames: {
      cover: `<div class="edge"></div><div class="wm">${MARK}</div>`,
      inner: `<div class="edge thin"></div>`,
    },
    css: `.canvas{background:var(--bg)}
.edge{position:absolute;left:0;top:0;bottom:0;width:10px;background:var(--accent)}.edge.thin{width:5px}
.wm{position:absolute;right:-60px;bottom:-80px;width:360px;opacity:.07}
${BIG_MARK(".wm")}
.cover .logo{--logo-w:190px}
.l-cover .cover-main{top:420px}
.head{border-bottom-color:var(--ink)}
.title{font-size:46px}`,
  },
];
