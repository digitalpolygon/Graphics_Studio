import type { SurfaceDesign, Variation } from "./merch";

/**
 * Built-in print designs (the AI writes its variations in the same format). They suit any brand: every logo, colour,
 * font and fact comes from the active brand, and each design still looks complete when a fact is missing.
 *
 * Each surface is HTML + CSS placed in `.print` (sized to the surface). Handlebars values: {{logo}} (main logo for the
 * fabric: colour on light, white on dark), {{logoColor}}, {{logoWhite}}, {{stacked}}, {{stackedColor}}, {{stackedWhite}},
 * {{mark}}, {{markColor}}, {{markWhite}} (image sources; a missing version falls back to the main logo, and no logo at
 * all to the brand name drawn as text), {{brand.name}}, {{hashtag}}, {{slogan}} (the tagline, or the name),
 * {{info.tagline}} {{info.dates}} {{info.datesShort}} {{info.venue}} {{info.city}} {{info.website}}, {{place}} (venue,
 * city), {{when}} (dates · place), {{type}} (badge type), {{sponsor.name}}, {{sponsor.role}}, {{sponsor.logo}}.
 * CSS variables: --ink, --accent, --fabric, --type-color, --c-<palette key>, --f-heading/display/condensed/body, and
 * --name-k / --tagline-k / --word-k / --slogan-k to scale text of unknown length.
 * Logos are styled by class (a wordmark is an <svg>, not an <img>) and get a box with both sides set, as a brand's
 * logo can be any shape.
 */

/** A logo image by its data key, styled by class. */
const img = (cls: string, key: string) => `<img class="${cls}" src="{{${key}}}" alt="">`;

/** A dot screen in one colour (no masks, so it also prints in the named-card PDF). */
const dots = (color: string, opacity: number, size = 26) =>
  `background-image:radial-gradient(circle,${color} 22%,transparent 26%);background-size:${size}px ${size}px;opacity:${opacity};`;

/** The network texture in one colour. */
const network = (color: string, opacity: number, size = 360) =>
  `background:${color};opacity:${opacity};-webkit-mask:url(assets/backgrounds/patterns/network.svg) 0 0/${size}px repeat;mask:url(assets/backgrounds/patterns/network.svg) 0 0/${size}px repeat;`;

/**
 * Sleeve prints (400 × 400 px = 4 × 4 in, bottom edge towards the hem): one small, deliberate detail per arm,
 * as on good event and team shirts. Never a filled square: it reads as a stuck-on patch.
 */
const sleeve = {
  /** The mark. */
  mark: (): SurfaceDesign => ({
    html: img("m", "mark"),
    css: `.m{position:absolute;left:90px;top:90px;width:220px;height:220px}`,
  }),
  /** The city (or the name) and the short dates. */
  city: (): SurfaceDesign => ({
    html: `<b>{{#if info.city}}{{info.city}}{{else}}{{brand.name}}{{/if}}</b><i></i>{{#if info.datesShort}}<span>{{info.datesShort}}</span>{{/if}}`,
    css: `.print{display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--ink);text-align:center}
b{max-width:340px;font:800 64px/1 var(--f-condensed);letter-spacing:.03em;text-transform:uppercase;overflow-wrap:anywhere}
i{width:70px;height:6px;margin:18px 0;border-radius:3px;background:var(--accent)}
span{font:700 36px/1 var(--f-heading);letter-spacing:.12em;text-transform:uppercase}`,
  }),
  /** The brand hashtag. */
  hashtag: (): SurfaceDesign => ({
    html: `<p>{{hashtag}}</p>`,
    css: `.print{display:grid;place-items:center;color:var(--ink)}
p{margin:0;font:800 calc(48px * var(--name-k)) / 1 var(--f-heading);white-space:nowrap}
p::first-letter{color:var(--accent)}`,
  }),
};

// ID cards are 75 × 100 mm card stock (886 × 1181 px) worn in a clear sleeve, so both sides show.
// The lanyard partner is highlighted on both: a labelled logo block on the front, a white chip or block on the back.
const SPONSOR_ROW = `{{#if sponsor.logo}}<div class="sponsor"><span>{{sponsor.role}}</span><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></div>{{/if}}`;
const CHIP = `{{#if sponsor.logo}}<div class="chip"><span>{{sponsor.role}}</span><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></div>{{/if}}`;
const BAND = `<div class="band">{{type}}</div>`;
const NAME = `<div class="name"><i></i><span>Name</span><i></i><span>Organisation</span></div>`;
const WEB = `{{#if info.website}}<p class="web">{{info.website}}</p>{{/if}}`;
const cardBase = `.print{background:#fff;font-family:var(--f-body)}
.band{position:absolute;left:0;right:0;bottom:0;height:170px;background:var(--type-color);color:#fff;display:grid;place-items:center;font:800 76px/1 var(--f-heading);letter-spacing:.14em;text-transform:uppercase}
.name span{display:block;margin-top:14px;font:700 24px/1 var(--f-heading);letter-spacing:.22em;text-transform:uppercase;color:var(--c-muted)}
.name i{display:block;height:3px;background:color-mix(in srgb,var(--c-muted) 40%,#fff);margin-top:110px}
.sponsor{position:absolute;left:0;right:0;display:flex;flex-direction:column;align-items:center;gap:14px;font:700 22px/1 var(--f-heading);letter-spacing:.18em;text-transform:uppercase;color:var(--c-muted)}
.sponsor img{height:72px;width:auto;max-width:520px}
.chip{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:22px;background:#fff;border-radius:999px;padding:22px 40px;font:600 26px var(--f-body);color:var(--c-muted);white-space:nowrap}
.chip img{height:64px;width:auto;max-width:360px}
.web{position:absolute;left:40px;right:40px;margin:0;text-align:center;font:700 42px var(--f-heading);overflow-wrap:anywhere}
.when{margin:0;font:600 26px/1.3 var(--f-body);text-align:center}`;

/** One lanyard tile (600 × 79, repeated along the strap): the logo and the sponsor. */
const lanyard = (background: string, logo: "logoWhite" | "logoColor", extra = ""): SurfaceDesign => ({
  html: `<div class="tile">${img("lg", logo)}{{#if sponsor.logo}}<span class="sp"><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></span>{{/if}}</div>`,
  css: `.print{background:${background}}
.tile{height:100%;display:flex;align-items:center;justify-content:space-around;white-space:nowrap;${extra}}
.lg{width:230px;height:50px}
.sp{background:#fff;border-radius:8px;padding:8px 16px;display:flex}
.sp img{height:44px;width:auto;max-width:180px}`,
});

export const BUILT_IN: Variation[] = [
  // ID cards
  {
    // printed once per person: their name and organisation, and a QR code that is theirs alone for check-in;
    // no CSS masks, since these go to the printer as a PDF and masks don't print reliably there
    id: "brand-idcard-named",
    product: "idcard",
    source: "brand",
    personal: true,
    name: "Named pass + QR",
    description: "Printed for each person: their name and organisation, and their own QR code for check-in. Nothing to write in by pen.",
    surfaces: {
      front: {
        html: `<div class="head">${img("lg", "logoWhite")}{{#if when}}<p class="when">{{when}}</p>{{/if}}</div><div class="rule"></div>
<div class="who"><h1 class="nm {{person.size}}">{{person.name}}</h1>{{#if person.org}}<p class="org">{{person.org}}</p>{{/if}}</div>
<div class="entry"><div class="qr">{{{person.qr}}}</div><div class="info"><p class="lbl">Entry pass</p><p class="how">Show this QR code at check-in</p><p class="code">{{person.code}}</p>
{{#if sponsor.logo}}<div class="sp"><span>{{sponsor.role}}</span><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></div>{{/if}}</div></div>${BAND}`,
        css: `${cardBase}
.head{position:absolute;inset:0 0 auto 0;height:300px;background:var(--c-primary);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;overflow:hidden;padding:0 60px}
.lg{width:620px;height:150px}
.when{color:color-mix(in srgb,var(--c-accent) 75%,#fff);font-weight:700}
.rule{position:absolute;top:300px;left:0;right:0;height:14px;background:var(--type-color)}
.who{position:absolute;top:350px;left:64px;right:64px;height:240px;display:flex;flex-direction:column;justify-content:center}
.nm{margin:0;font:800 88px/1.04 var(--f-display);letter-spacing:-.02em;color:var(--c-primary);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.nm.m{font-size:70px}.nm.s{font-size:56px}
.org{margin:16px 0 0;font:600 34px/1.2 var(--f-body);color:var(--c-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.entry{position:absolute;top:620px;left:64px;right:64px;height:350px;display:flex;align-items:center;gap:36px;padding-top:24px;border-top:3px solid color-mix(in srgb,var(--c-muted) 30%,#fff)}
.qr{flex:none;width:300px;height:300px;padding:16px;background:#fff;border:4px solid var(--c-primary);border-radius:18px}
.qr svg{display:block;width:100%;height:100%}
.info{flex:1;min-width:0;display:flex;flex-direction:column;gap:12px}
.lbl{margin:0;font:700 22px/1.2 var(--f-heading);letter-spacing:.18em;text-transform:uppercase;color:var(--type-color)}
.how{margin:0;font:600 28px/1.3 var(--f-body);color:var(--c-primary)}
.code{margin:4px 0 0;font:700 30px/1 var(--f-display);letter-spacing:.06em;color:var(--c-primary);overflow-wrap:anywhere}
.sp{margin-top:14px;display:flex;flex-direction:column;gap:10px;font:700 18px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase;color:var(--c-muted)}
.sp img{height:56px;width:auto;max-width:100%;object-fit:contain;object-position:left}`,
      },
      back: {
        html: `${img("lg", "logoWhite")}${WEB}<p class="note">Your QR code is your entry pass.<br>Please wear your badge at all times and don't share it.</p>${CHIP}${BAND}`,
        css: `${cardBase}
.print{background:linear-gradient(180deg,var(--c-primary),var(--c-dark))}
.lg{position:absolute;top:120px;left:93px;width:700px;height:300px}
.web{top:470px;color:color-mix(in srgb,var(--c-accent) 75%,#fff)}
.note{position:absolute;top:560px;left:60px;right:60px;margin:0;text-align:center;font:500 26px/1.45 var(--f-body);color:#fff;opacity:.85}
.chip{top:700px}`,
      },
      lanyard: lanyard("var(--c-primary)", "logoWhite"),
    },
  },
  {
    id: "brand-idcard-header",
    product: "idcard",
    source: "brand",
    name: "Colour header",
    description: "Logo on a dotted brand header, write-on name and organisation, the lanyard partner and a colour band per badge type.",
    surfaces: {
      front: {
        html: `<div class="head"><div class="tx"></div>${img("lg", "logoWhite")}</div><div class="rule"></div>${NAME}${SPONSOR_ROW}${BAND}`,
        css: `${cardBase}
.head{position:absolute;inset:0 0 auto 0;height:380px;background:var(--c-primary);display:grid;place-items:center;overflow:hidden}
.tx{position:absolute;inset:auto 0 0 0;height:160px;${dots("#fff", 0.16)}-webkit-mask:linear-gradient(transparent,#000);mask:linear-gradient(transparent,#000)}
.lg{position:relative;width:600px;height:220px}
.rule{position:absolute;top:380px;left:0;right:0;height:16px;background:var(--type-color)}
.name{position:absolute;top:410px;left:70px;right:70px}
.sponsor{bottom:200px}`,
      },
      back: {
        html: `<div class="tx"></div>${img("lg", "logoWhite")}${WEB}<p class="note">Please wear your badge at all times</p>${CHIP}${BAND}`,
        css: `${cardBase}
.print{background:linear-gradient(180deg,var(--c-primary),var(--c-dark))}
.tx{position:absolute;left:0;right:0;bottom:170px;height:260px;${dots("#fff", 0.12)}}
.lg{position:absolute;top:110px;left:93px;width:700px;height:300px}
.web{top:480px;color:color-mix(in srgb,var(--c-accent) 75%,#fff)}
.note{position:absolute;top:560px;left:0;right:0;margin:0;text-align:center;font:500 26px var(--f-body);color:#fff;opacity:.85}
.chip{top:670px}`,
      },
      lanyard: lanyard("var(--c-primary)", "logoWhite"),
    },
  },
  {
    id: "brand-idcard-stripe",
    product: "idcard",
    source: "brand",
    name: "Side stripe",
    description: "Clean white card with the badge type running up a coloured side stripe.",
    surfaces: {
      front: {
        html: `<div class="stripe"><span>{{type}}</span></div>${img("lg", "logoColor")}${NAME}${SPONSOR_ROW}{{#if when}}<p class="when foot">{{when}}</p>{{/if}}`,
        css: `${cardBase}
.stripe{position:absolute;left:0;top:0;bottom:0;width:170px;background:var(--type-color);display:grid;place-items:center}
.stripe span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-90deg);white-space:nowrap;color:#fff;font:800 90px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase}
.lg{position:absolute;top:60px;left:224px;width:600px;height:260px}
.name{position:absolute;top:400px;left:224px;right:62px}
.sponsor{left:170px;bottom:150px}
.foot{position:absolute;left:200px;right:30px;bottom:50px;color:var(--c-muted)}`,
      },
      back: {
        html: `<div class="stripe"></div>${img("mk", "markColor")}${WEB}<p class="note">Please wear your badge at all times</p>${SPONSOR_ROW}`,
        css: `${cardBase}
.stripe{position:absolute;right:0;top:0;bottom:0;width:170px;background:var(--type-color)}
.mk{position:absolute;top:130px;left:100px;width:516px;height:340px}
.web{top:560px;left:20px;right:190px;color:var(--c-primary)}
.note{position:absolute;top:650px;left:0;right:170px;margin:0;text-align:center;font:500 26px var(--f-body);color:var(--c-muted)}
.sponsor{right:170px;bottom:150px;gap:18px}
.sponsor img{height:84px}`,
      },
      lanyard: lanyard("#fff", "logoColor", "border-top:6px solid var(--c-accent);border-bottom:6px solid var(--c-accent)"),
    },
  },
  {
    id: "brand-idcard-colour",
    product: "idcard",
    source: "brand",
    name: "Full colour",
    description: "The top of the card is filled with the badge colour, so types are easy to tell apart across a room.",
    surfaces: {
      front: {
        html: `<div class="top"><div class="tx"></div>${img("lg", "logoWhite")}<div class="type">{{type}}</div></div>${NAME}${SPONSOR_ROW}`,
        css: `${cardBase}
.top{position:absolute;inset:0 0 auto 0;height:600px;background:var(--type-color);overflow:hidden}
.tx{position:absolute;inset:auto 0 0 0;height:240px;${dots("#fff", 0.18, 30)}-webkit-mask:linear-gradient(transparent,#000);mask:linear-gradient(transparent,#000)}
.lg{position:absolute;top:56px;left:133px;width:620px;height:280px}
.type{position:absolute;left:0;right:0;top:420px;text-align:center;color:#fff;font:800 88px/1 var(--f-heading);letter-spacing:.12em;text-transform:uppercase}
.name{position:absolute;top:610px;left:70px;right:70px}
.sponsor{bottom:56px}`,
      },
      back: {
        html: `${img("water", "markWhite")}${img("lg", "logoWhite")}{{#if info.website}}<p class="web">{{info.website}}</p>{{/if}}${CHIP}<p class="note">Please wear your badge at all times</p>`,
        css: `${cardBase}
.print{background:var(--type-color)}
.water{position:absolute;right:-150px;bottom:-70px;width:640px;height:640px;opacity:.12}
.lg{position:absolute;top:130px;left:93px;width:700px;height:300px}
.web{top:500px;color:#fff}
.chip{top:640px}
.note{position:absolute;bottom:80px;left:0;right:0;margin:0;text-align:center;font:500 26px var(--f-body);color:#fff;opacity:.85}`,
      },
      lanyard: lanyard("var(--c-accent)", "logoWhite"),
    },
  },
  {
    id: "brand-idcard-pass",
    product: "idcard",
    source: "brand",
    name: "Event pass",
    description: "Ticket-style pass: coloured top with the badge type, a perforated tear line and a write-on stub.",
    surfaces: {
      front: {
        html: `<div class="top">${img("lg", "logoWhite")}<div class="pass"><span>{{type}}</span><em>Pass</em></div>{{#if info.dates}}<p class="d">{{info.dates}}</p>{{/if}}</div><div class="perf"></div>${NAME}${SPONSOR_ROW}`,
        css: `${cardBase}
.top{position:absolute;inset:0 0 auto 0;height:600px;background:var(--type-color)}
.lg{position:absolute;top:44px;left:143px;width:600px;height:280px}
.pass{position:absolute;left:0;right:0;top:370px;text-align:center;color:#fff}
.pass span{display:block;font:800 82px/1 var(--f-heading);letter-spacing:.1em;text-transform:uppercase}
.pass em{display:block;margin-top:14px;font:700 30px/1 var(--f-heading);font-style:normal;letter-spacing:.6em;text-transform:uppercase;opacity:.85}
.d{position:absolute;left:0;right:0;top:530px;margin:0;text-align:center;font:600 26px var(--f-body);color:#fff;opacity:.9}
.perf{position:absolute;top:600px;left:50px;right:50px;border-top:4px dashed color-mix(in srgb,var(--c-muted) 40%,#fff)}
.perf::before,.perf::after{content:"";position:absolute;top:-36px;width:68px;height:68px;border-radius:50%;background:var(--c-light)}
.perf::before{left:-84px}.perf::after{right:-84px}
.name{position:absolute;top:610px;left:70px;right:70px}
.sponsor{bottom:56px}`,
      },
      back: {
        html: `<div class="strip"></div>${img("lg", "logoColor")}{{#if info.venue}}<p class="v">{{info.venue}}</p>{{/if}}{{#if info.city}}<p class="c">{{info.city}}{{#if info.dates}} · {{info.dates}}{{/if}}</p>{{else}}{{#if info.dates}}<p class="c">{{info.dates}}</p>{{/if}}{{/if}}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}${SPONSOR_ROW}<p class="note">Please wear your pass at all times</p>`,
        css: `${cardBase}
.strip{position:absolute;inset:0 0 auto 0;height:50px;background:var(--type-color)}
.lg{position:absolute;top:120px;left:118px;width:650px;height:300px}
.v{position:absolute;top:490px;left:40px;right:40px;margin:0;text-align:center;font:800 50px/1.1 var(--f-heading);color:var(--c-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.c{position:absolute;top:570px;left:40px;right:40px;margin:0;text-align:center;font:600 28px var(--f-body);color:var(--c-muted)}
.w{position:absolute;top:640px;left:40px;right:40px;margin:0;text-align:center;font:800 40px var(--f-heading);color:var(--c-accent);overflow-wrap:anywhere}
.sponsor{bottom:170px}
.note{position:absolute;bottom:70px;left:0;right:0;margin:0;text-align:center;font:500 26px var(--f-body);color:var(--c-muted)}`,
      },
      lanyard: lanyard("repeating-linear-gradient(-45deg,var(--c-primary) 0 26px,var(--c-dark) 26px 52px)", "logoWhite"),
    },
  },
  {
    id: "brand-idcard-midnight",
    product: "idcard",
    source: "brand",
    name: "Midnight",
    description: "Dark card with the network texture, a badge-type pill and a white write-on panel.",
    surfaces: {
      front: {
        html: `<div class="pattern"></div>${img("lg", "logoWhite")}<div class="pill">{{type}}</div><div class="panel">${NAME}</div>${CHIP}`,
        css: `${cardBase}
.print{background:linear-gradient(160deg,var(--c-dark),var(--c-primary) 60%)}
.pattern{position:absolute;inset:0;${network("var(--c-secondary)", 0.35)}}
.lg{position:absolute;top:60px;left:143px;width:600px;height:260px}
.pill{position:absolute;top:390px;left:50%;transform:translateX(-50%);padding:22px 52px;border-radius:999px;background:var(--type-color);box-shadow:0 0 0 6px rgba(255,255,255,.35);color:#fff;font:800 54px/1 var(--f-heading);letter-spacing:.14em;text-transform:uppercase;white-space:nowrap}
.panel{position:absolute;top:530px;left:50px;right:50px;height:330px;background:#fff;border-radius:32px;padding:0 46px}
.panel .name i:first-child{margin-top:80px}
.chip{bottom:76px}`,
      },
      back: {
        html: `<div class="pattern"></div>${img("mk", "markColor")}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}{{#if when}}<p class="when d">{{when}}</p>{{/if}}${SPONSOR_ROW}<div class="foot"></div>`,
        css: `${cardBase}
.pattern{position:absolute;inset:0;${network("var(--c-primary)", 0.1)}}
.mk{position:absolute;top:120px;left:143px;width:600px;height:320px}
.w{position:absolute;top:540px;left:40px;right:40px;margin:0;text-align:center;font:800 46px var(--f-heading);color:var(--c-primary);overflow-wrap:anywhere}
.d{position:absolute;top:630px;left:50px;right:50px;color:var(--c-muted)}
.sponsor{bottom:170px}
.sponsor img{height:84px}
.foot{position:absolute;left:0;right:0;bottom:0;height:44px;background:var(--type-color)}`,
      },
      lanyard: lanyard("var(--c-dark)", "logoWhite", "border-top:5px solid var(--c-secondary);border-bottom:5px solid var(--c-secondary)"),
    },
  },
  {
    id: "brand-idcard-diagonal",
    product: "idcard",
    source: "brand",
    name: "Diagonal",
    description: "A bold diagonal cut of badge colour across the top and a brand-colour footer that features the lanyard partner.",
    surfaces: {
      front: {
        html: `<div class="slash"></div>${img("lg", "logoWhite")}<div class="type">{{type}}</div>${NAME}{{#if sponsor.logo}}<div class="foot"><span>{{sponsor.role}}</span><b><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></b></div>{{/if}}`,
        css: `${cardBase}
.slash{position:absolute;inset:0 0 auto 0;height:600px;background:var(--type-color);clip-path:polygon(0 0,100% 0,100% 72%,0 100%)}
.lg{position:absolute;top:50px;left:143px;width:600px;height:260px}
.type{position:absolute;top:400px;left:70px;color:#fff;font:800 74px/1 var(--f-heading);letter-spacing:.1em;text-transform:uppercase;transform:rotate(-7deg);transform-origin:left}
.name{position:absolute;top:580px;left:70px;right:70px}
.foot{position:absolute;left:0;right:0;bottom:0;height:200px;background:var(--c-primary);display:flex;align-items:center;justify-content:center;gap:26px;font:600 26px var(--f-body);color:#fff}
.foot b{background:#fff;border-radius:14px;padding:16px 26px;display:flex}
.foot img{height:68px;width:auto;max-width:360px}`,
      },
      back: {
        html: `<div class="slash"></div>${img("lg", "logoWhite")}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}<p class="note">Please wear your badge at all times</p>${SPONSOR_ROW}<div class="type">{{type}}</div>`,
        css: `${cardBase}
.slash{position:absolute;inset:0 0 auto 0;height:640px;background:var(--c-primary);clip-path:polygon(0 0,100% 0,100% 100%,0 72%)}
.lg{position:absolute;top:80px;left:118px;width:650px;height:300px}
.w{position:absolute;top:660px;left:40px;right:40px;margin:0;text-align:center;font:800 42px var(--f-heading);color:var(--c-primary);overflow-wrap:anywhere}
.note{position:absolute;top:736px;left:0;right:0;margin:0;text-align:center;font:500 26px var(--f-body);color:var(--c-muted)}
.sponsor{bottom:170px}
.type{position:absolute;left:0;right:0;bottom:0;height:130px;background:var(--type-color);color:#fff;display:grid;place-items:center;font:800 54px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase}`,
      },
      lanyard: lanyard("linear-gradient(100deg,var(--c-accent) 0 50%,var(--c-primary) 50%)", "logoWhite"),
    },
  },
  {
    id: "brand-idcard-frame",
    product: "idcard",
    source: "brand",
    name: "Framed",
    description: "Minimal white card inside a thick rounded frame in the badge colour.",
    surfaces: {
      front: {
        html: `<div class="frame"></div>${img("lg", "logoColor")}<div class="type">{{type}}</div>${NAME}${SPONSOR_ROW}{{#if info.dates}}<p class="when d">{{info.dates}}{{#if info.city}} · {{info.city}}{{/if}}</p>{{/if}}`,
        css: `${cardBase}
.frame{position:absolute;inset:28px;border:20px solid var(--type-color);border-radius:44px}
.lg{position:absolute;top:86px;left:173px;width:540px;height:240px}
.type{position:absolute;top:380px;left:0;right:0;text-align:center;color:var(--type-color);font:800 64px/1 var(--f-heading);letter-spacing:.2em;text-transform:uppercase}
.type::after{content:"";display:block;width:110px;height:7px;border-radius:4px;margin:26px auto 0;background:var(--c-accent)}
.name{position:absolute;top:470px;left:110px;right:110px}
.sponsor{bottom:190px}
.d{position:absolute;bottom:100px;left:80px;right:80px;color:var(--c-muted)}`,
      },
      back: {
        html: `<div class="frame"></div>${img("mk", "markColor")}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}<p class="note">Please wear your badge at all times</p>${SPONSOR_ROW}`,
        css: `${cardBase}
.frame{position:absolute;inset:28px;border:20px solid var(--type-color);border-radius:44px}
.mk{position:absolute;top:150px;left:173px;width:540px;height:340px}
.w{position:absolute;top:590px;left:80px;right:80px;margin:0;text-align:center;font:800 42px var(--f-heading);color:var(--c-primary);overflow-wrap:anywhere}
.note{position:absolute;top:670px;left:0;right:0;margin:0;text-align:center;font:500 26px var(--f-body);color:var(--c-muted)}
.sponsor{bottom:160px;gap:18px}
.sponsor img{height:84px}`,
      },
      lanyard: lanyard("#fff", "logoColor", "border-top:5px solid var(--c-primary);border-bottom:5px solid var(--c-primary)"),
    },
  },
  {
    id: "brand-idcard-classic",
    product: "idcard",
    source: "brand",
    name: "Classic",
    description: "A big badge-type header, a round seal with the mark and write-on lines; the back is the stacked logo over a dot screen.",
    surfaces: {
      front: {
        html: `<div class="top"><small>{{brand.name}}</small><h1>{{type}}</h1></div><div class="seal">${img("mk", "markColor")}</div>{{#if info.dates}}<p class="dt">{{info.dates}}</p>{{/if}}${NAME}${SPONSOR_ROW}`,
        css: `${cardBase}
.top{position:absolute;inset:0 0 auto 0;height:460px;background:var(--type-color);color:#fff}
.top small{position:absolute;top:70px;left:70px;right:330px;font:700 30px/1.1 var(--f-heading);letter-spacing:.08em;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top h1{position:absolute;top:150px;left:64px;right:40px;margin:0;font:800 100px/1 var(--f-heading);text-transform:uppercase;white-space:nowrap}
.seal{position:absolute;top:330px;right:70px;width:230px;height:230px;border-radius:50%;background:#fff;box-shadow:0 0 0 10px var(--type-color) inset;display:grid;place-items:center}
.seal::before{content:"";position:absolute;inset:-14px;border-radius:50%;border:8px dashed var(--type-color);opacity:.35}
.seal .mk{width:140px;height:140px}
.dt{position:absolute;top:500px;left:70px;right:330px;margin:0;font:800 40px/1.15 var(--f-heading);color:var(--type-color)}
.name{position:absolute;top:640px;left:70px;right:70px}
.sponsor{bottom:44px}`,
      },
      back: {
        html: `<small class="l">{{brand.name}}</small>{{#if info.datesShort}}<small class="r">{{info.datesShort}}</small>{{/if}}<div class="tx"></div>${img("lg", "stackedColor")}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}${SPONSOR_ROW}`,
        css: `${cardBase}
small{position:absolute;top:60px;font:800 30px/1 var(--f-heading);letter-spacing:.06em;color:var(--c-primary);white-space:nowrap}
.l{left:70px;max-width:440px;overflow:hidden;text-overflow:ellipsis}.r{right:70px}
.tx{position:absolute;left:0;right:0;top:700px;height:260px;${dots("var(--type-color)", 0.22, 30)}}
.lg{position:absolute;top:140px;left:193px;width:500px;height:400px}
.w{position:absolute;top:600px;left:40px;right:40px;margin:0;text-align:center;font:700 40px var(--f-heading);color:var(--c-primary);overflow-wrap:anywhere}
.sponsor{bottom:110px}`,
      },
      lanyard: lanyard("#fff", "logoColor"),
    },
  },
  {
    id: "brand-idcard-stacked",
    product: "idcard",
    source: "brand",
    name: "Stacked centre",
    description: "The stacked logo on top, a full-width badge-type bar, and a back given over to the lanyard partner.",
    surfaces: {
      front: {
        html: `${img("lg", "stackedColor")}<div class="bar">{{type}}</div>${NAME}<div class="partner"></div>${SPONSOR_ROW}`,
        css: `${cardBase}
.lg{position:absolute;top:60px;left:143px;width:600px;height:360px}
.bar{position:absolute;top:470px;left:0;right:0;height:120px;background:var(--type-color);color:#fff;display:grid;place-items:center;font:800 64px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase}
.name{position:absolute;top:590px;left:70px;right:70px}
.partner{position:absolute;left:0;right:0;bottom:0;height:200px;background:var(--c-light)}
.sponsor{bottom:46px}`,
      },
      back: {
        html: `${img("lg", "stackedColor")}<i class="rl"></i>{{#if sponsor.logo}}<p class="thanks">Thank you to our</p><p class="role">{{sponsor.role}}</p><img class="sp" src="{{sponsor.logo}}" alt="{{sponsor.name}}">{{else}}{{#if info.tagline}}<p class="tag">{{info.tagline}}</p>{{/if}}{{/if}}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}<div class="foot"></div>`,
        css: `${cardBase}
.lg{position:absolute;top:80px;left:193px;width:500px;height:300px}
.rl{position:absolute;top:420px;left:50%;transform:translateX(-50%);width:120px;height:8px;border-radius:4px;background:var(--c-accent)}
.thanks{position:absolute;top:490px;left:0;right:0;margin:0;text-align:center;font:500 30px var(--f-body);color:var(--c-muted)}
.role{position:absolute;top:540px;left:0;right:0;margin:0;text-align:center;font:800 40px var(--f-heading);letter-spacing:.14em;text-transform:uppercase;color:var(--c-primary)}
.sp{position:absolute;top:640px;left:50%;transform:translateX(-50%);height:150px;width:auto;max-width:640px}
.tag{position:absolute;top:500px;left:80px;right:80px;margin:0;text-align:center;font:800 54px/1.15 var(--f-display);color:var(--c-primary)}
.w{position:absolute;bottom:120px;left:40px;right:40px;margin:0;text-align:center;font:700 34px var(--f-heading);color:var(--c-primary);overflow-wrap:anywhere}
.foot{position:absolute;left:0;right:0;bottom:0;height:60px;background:var(--type-color)}`,
      },
      lanyard: lanyard("var(--c-primary)", "logoWhite"),
    },
  },
  // the presenting / lanyard partner gets a ribbon across the top of the badge
  {
    id: "brand-idcard-ribbon",
    product: "idcard",
    source: "brand",
    name: "Partner ribbon",
    description: "The lanyard partner on a ribbon across the top, then the logo on the brand colour, a badge-type bar and write-on lines.",
    surfaces: {
      front: {
        html: `{{#if sponsor.logo}}<div class="ribbon"><span>{{sponsor.role}}</span><img src="{{sponsor.logo}}" alt="{{sponsor.name}}"></div>{{/if}}<div class="hero">${img("lg", "logoWhite")}</div><div class="bar">{{type}}</div>${NAME}{{#if when}}<p class="when d">{{when}}</p>{{/if}}`,
        css: `${cardBase}
.ribbon{position:absolute;inset:0 0 auto 0;height:150px;display:flex;align-items:center;justify-content:center;gap:26px;font:700 24px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase;color:var(--c-muted);border-bottom:6px solid var(--c-accent)}
.ribbon img{height:76px;width:auto;max-width:420px}
.hero{position:absolute;top:156px;left:0;right:0;height:360px;background:var(--c-primary);display:grid;place-items:center}
.lg{width:560px;height:240px}
.bar{position:absolute;top:516px;left:0;right:0;height:120px;background:var(--type-color);color:#fff;display:grid;place-items:center;font:800 64px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase}
.name{position:absolute;top:640px;left:70px;right:70px}
.d{position:absolute;bottom:56px;left:50px;right:50px;color:var(--c-muted)}`,
      },
      back: {
        html: `${img("water", "markWhite")}${img("lg", "stackedWhite")}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}${CHIP}<div class="bar">{{type}}</div>`,
        css: `${cardBase}
.print{background:var(--c-primary)}
.water{position:absolute;left:-160px;bottom:40px;width:620px;height:620px;opacity:.08}
.lg{position:absolute;top:110px;left:193px;width:500px;height:420px}
.w{position:absolute;top:600px;left:40px;right:40px;margin:0;text-align:center;font:800 40px var(--f-heading);color:color-mix(in srgb,var(--c-accent) 75%,#fff);overflow-wrap:anywhere}
.chip{top:720px}
.bar{position:absolute;left:0;right:0;bottom:0;height:120px;background:var(--type-color);color:#fff;display:grid;place-items:center;font:800 56px/1 var(--f-heading);letter-spacing:.16em;text-transform:uppercase}`,
      },
      lanyard: lanyard("#fff", "logoColor", "border-top:5px solid var(--c-primary);border-bottom:5px solid var(--c-primary)"),
    },
  },

  // T-shirts
  {
    id: "brand-tshirt-logo",
    product: "tshirt",
    source: "brand",
    name: "Big logo",
    description: "The full logo across the chest; the mark, name and dates on the back.",
    surfaces: {
      leftSleeve: sleeve.mark(), rightSleeve: sleeve.city(),
      front: { html: img("lg", "logo"), css: `.lg{position:absolute;top:40px;left:20px;width:960px;height:520px}` },
      back: {
        html: `${img("mk", "mark")}<h1>{{brand.name}}</h1>{{#if when}}<p class="d">{{when}}</p>{{/if}}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
.mk{display:block;margin:30px auto 0;width:420px;height:380px}
h1{margin:70px 40px 0;font:800 calc(116px * var(--name-k))/1.05 var(--f-heading);letter-spacing:.03em;text-transform:uppercase}
.d{margin:36px 40px 0;font:700 46px/1.25 var(--f-heading);color:var(--accent)}
.w{margin:36px 0 0;font:700 40px var(--f-heading);letter-spacing:.06em}`,
      },
    },
  },
  {
    id: "brand-tshirt-chest",
    product: "tshirt",
    source: "brand",
    name: "Left chest + stripes",
    description: "Small logo on the left chest; speed stripes and the name in big type on the back.",
    surfaces: {
      leftSleeve: sleeve.mark(), rightSleeve: sleeve.hashtag(),
      front: { html: img("lg", "logo"), css: `.lg{position:absolute;top:40px;left:540px;width:420px;height:220px;object-position:right top}` },
      back: {
        html: `<div class="stripes"><i></i><i></i><i></i></div><h1>{{brand.name}}</h1>{{#if info.tagline}}<h2>{{info.tagline}}</h2>{{/if}}{{#if when}}<p>{{when}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
.stripes{display:flex;flex-direction:column;gap:34px;margin:80px 0 0}
.stripes i{display:block;height:44px;border-radius:22px;background:var(--ink)}
.stripes i:nth-child(1){margin:0 80px 0 260px}.stripes i:nth-child(2){margin:0 170px;background:var(--accent)}.stripes i:nth-child(3){margin:0 260px 0 80px}
h1{margin:110px 30px 0;font:800 calc(170px * var(--name-k))/1 var(--f-heading);letter-spacing:-.01em;overflow-wrap:anywhere}
h2{margin:44px 40px 0;font:800 calc(70px * var(--tagline-k))/1.1 var(--f-heading);letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
p{margin:44px 40px 0;font:700 44px/1.25 var(--f-heading)}`,
      },
    },
  },
  {
    id: "brand-tshirt-type",
    product: "tshirt",
    source: "brand",
    name: "Stacked type",
    description: "Poster-style stacked name on the front, hashtag and website on the back.",
    surfaces: {
      leftSleeve: sleeve.hashtag(), rightSleeve: sleeve.city(),
      front: {
        html: `${img("mk", "mark")}<h1>{{brand.name}}</h1>{{#if when}}<p>{{when}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
.mk{display:block;margin:20px auto 0;width:300px;height:200px}
h1{width:min-content;margin:50px auto 0;font:800 calc(220px * var(--word-k))/.9 var(--f-condensed);text-transform:uppercase}
h1::first-line{color:var(--accent)}
p{margin:50px 40px 0;font:700 44px/1.25 var(--f-heading)}`,
      },
      back: {
        html: `<h1>{{hashtag}}</h1>{{#if info.website}}<p>{{info.website}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
h1{margin:120px 30px 0;font:800 calc(140px * var(--name-k))/1 var(--f-heading);white-space:nowrap}
p{margin:40px 0 0;font:700 60px var(--f-heading);color:var(--accent);letter-spacing:.04em}`,
      },
    },
  },
  // Statement tees: something people wear after the event, not a staff uniform
  {
    id: "brand-tshirt-slogan",
    product: "tshirt",
    source: "brand",
    name: "Big slogan",
    description: "The tagline stacked huge on the front, one word per line; the name and dates on the back.",
    surfaces: {
      leftSleeve: sleeve.mark(), rightSleeve: sleeve.hashtag(),
      front: {
        html: `<h1>{{slogan}}</h1><i></i><p>{{brand.name}}</p>`,
        css: `.print{text-align:center;color:var(--ink)}
h1{width:min-content;margin:40px auto 0;font:800 calc(200px * var(--slogan-k))/.92 var(--f-condensed);text-transform:uppercase}
h1::first-line{color:var(--accent)}
i{display:block;width:160px;height:14px;margin:56px auto 0;border-radius:7px;background:var(--accent)}
p{margin:44px 40px 0;font:800 44px/1.2 var(--f-heading);letter-spacing:.08em;text-transform:uppercase}`,
      },
      back: {
        html: `${img("mk", "mark")}<h1>{{brand.name}}</h1>{{#if when}}<p class="s">{{when}}</p>{{/if}}{{#if info.website}}<p class="w">{{info.website}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
.mk{display:block;margin:120px auto 0;width:360px;height:300px}
h1{margin:70px 40px 0;font:800 calc(130px * var(--name-k))/1.05 var(--f-heading)}
.s{margin:40px 40px 0;font:600 44px/1.3 var(--f-heading);letter-spacing:.04em}
.w{margin:30px 0 0;font:700 44px var(--f-heading);color:var(--accent)}`,
      },
    },
  },
  {
    id: "brand-tshirt-ticket",
    product: "tshirt",
    source: "brand",
    name: "Admit one",
    description: "An oversized event ticket, class: all access, with a stamp of the mark; a big “see you at” on the back.",
    surfaces: {
      leftSleeve: sleeve.city(), rightSleeve: sleeve.mark(),
      front: {
        html: `<div class="ticket"><div class="head">{{brand.name}}</div><div class="rows"><p><small>Admit</small>One</p>{{#if info.venue}}<p><small>Venue</small>{{info.venue}}</p>{{else}}{{#if info.city}}<p><small>City</small>{{info.city}}</p>{{/if}}{{/if}}{{#if info.datesShort}}<p><small>Valid</small>{{info.datesShort}}</p>{{/if}}<p><small>Class</small><b>All access</b></p></div><div class="stub"><span>Admit one</span></div></div><div class="stamp">${img("mk", "mark")}</div>`,
        css: `.print{color:var(--ink)}
.ticket{position:absolute;top:150px;left:40px;width:920px;height:700px;border:12px solid var(--ink);border-radius:30px;transform:rotate(-4deg)}
.head{height:120px;padding:0 30px;background:var(--ink);color:var(--fabric);display:flex;align-items:center;justify-content:center;font:800 44px/1 var(--f-heading);letter-spacing:.06em;text-transform:uppercase;border-radius:16px 16px 0 0;white-space:nowrap;overflow:hidden}
.rows{position:absolute;top:150px;left:50px;width:600px}
.rows p{margin:0 0 20px;font:800 60px/1 var(--f-condensed);text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rows small{display:block;margin-bottom:4px;font:700 32px var(--f-heading);letter-spacing:.18em}
.rows b{font-weight:inherit;color:var(--accent)}
.stub{position:absolute;top:120px;bottom:0;right:0;width:200px;border-left:10px dashed var(--ink)}
.stub span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-90deg);white-space:nowrap;font:800 80px/1 var(--f-condensed);letter-spacing:.06em;text-transform:uppercase}
.stamp{position:absolute;right:40px;top:730px;width:300px;height:300px;border-radius:50%;border:12px solid var(--accent);display:grid;place-items:center;transform:rotate(14deg)}
.stamp::before{content:"";position:absolute;inset:14px;border-radius:50%;border:5px dashed var(--accent)}
.stamp .mk{width:170px;height:170px}`,
      },
      back: {
        html: `<p class="k">See you at</p><h1>{{brand.name}}</h1><div class="perf"></div>{{#if when}}<p class="w">{{when}}</p>{{/if}}{{#if info.website}}<p class="u">{{info.website}}</p>{{/if}}`,
        css: `.print{text-align:center;color:var(--ink)}
.k{margin:120px 0 0;font:800 130px/1 var(--f-condensed);text-transform:uppercase}
h1{margin:20px 30px 0;font:800 calc(210px * var(--name-k))/1 var(--f-condensed);text-transform:uppercase;color:var(--accent);overflow-wrap:anywhere}
.perf{position:relative;margin:100px 80px 0;border-top:12px dashed var(--ink)}
.perf::before,.perf::after{content:"";position:absolute;top:-42px;width:72px;height:72px;border-radius:50%;border:12px solid var(--ink)}
.perf::before{left:-60px}.perf::after{right:-60px}
.w{margin:90px 40px 0;font:700 46px/1.3 var(--f-heading)}
.u{margin:30px 0 0;font:700 44px var(--f-heading);color:var(--accent)}`,
      },
    },
  },

  // Tote bags
  {
    id: "brand-tote-logo",
    product: "tote",
    source: "brand",
    name: "Logo",
    description: "The logo with the website underneath.",
    surfaces: {
      front: {
        html: `${img("lg", "logo")}{{#if info.website}}<p>{{info.website}}</p>{{/if}}`,
        css: `.lg{position:absolute;top:160px;left:40px;width:920px;height:480px}
p{position:absolute;top:720px;left:40px;right:40px;margin:0;text-align:center;font:700 54px var(--f-heading);color:var(--accent);letter-spacing:.04em;overflow-wrap:anywhere}`,
      },
    },
  },
  {
    id: "brand-tote-slogan",
    product: "tote",
    source: "brand",
    name: "Big type",
    description: "The tagline stacked in huge type, with the logo underneath.",
    surfaces: {
      front: {
        html: `<h1>{{slogan}}</h1><div class="line"></div>${img("lg", "logo")}`,
        css: `.print{color:var(--ink)}
h1{position:absolute;left:50%;top:40px;height:560px;width:min-content;margin:0;transform:translateX(-50%);display:flex;align-items:center;text-align:center;font:800 calc(160px * var(--slogan-k))/.92 var(--f-condensed);text-transform:uppercase}
.line{position:absolute;left:60px;right:60px;top:640px;height:8px;background:var(--accent);border-radius:4px}
.lg{position:absolute;top:700px;left:200px;width:600px;height:240px}`,
      },
    },
  },
  {
    id: "brand-tote-badge",
    product: "tote",
    source: "brand",
    name: "Round badge",
    description: "Circular badge with the mark, the name, the tagline and the place.",
    surfaces: {
      front: {
        html: `<div class="ring">${img("mk", "mark")}<h1>{{brand.name}}</h1>{{#if info.tagline}}<h2>{{info.tagline}}</h2>{{/if}}{{#if place}}<p>{{place}}</p>{{/if}}</div>`,
        css: `.ring{position:absolute;inset:40px;border:14px solid var(--ink);border-radius:50%;text-align:center;color:var(--ink);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 110px}
.ring::after{content:"";position:absolute;inset:22px;border:4px dashed var(--accent);border-radius:50%}
.mk{width:260px;height:220px}
h1{margin:36px 0 0;font:800 calc(100px * var(--name-k))/1.05 var(--f-heading)}
h2{margin:20px 0 0;font:800 calc(42px * var(--tagline-k))/1.15 var(--f-heading);letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
p{margin:26px 0 0;font:700 34px/1.25 var(--f-heading)}`,
      },
    },
  },

  // Caps
  {
    id: "brand-cap-logo",
    product: "cap",
    source: "brand",
    name: "Full logo",
    description: "The logo across the front panel.",
    surfaces: { front: { html: img("lg", "logo"), css: `.lg{position:absolute;top:25px;left:20px;width:760px;height:400px}` } },
  },
  {
    id: "brand-cap-mark",
    product: "cap",
    source: "brand",
    name: "Mark",
    description: "Just the mark: simple to embroider.",
    surfaces: { front: { html: img("mk", "mark"), css: `.mk{position:absolute;top:20px;left:150px;width:500px;height:410px}` } },
  },
  {
    id: "brand-cap-word",
    product: "cap",
    source: "brand",
    name: "Wordmark",
    description: "The name in heavy type with the short dates (or the tagline) in the accent colour.",
    surfaces: {
      front: {
        html: `<h1>{{brand.name}}</h1>{{#if info.datesShort}}<p>{{info.datesShort}}</p>{{else}}{{#if info.tagline}}<p>{{info.tagline}}</p>{{/if}}{{/if}}`,
        css: `.print{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:var(--ink);padding:0 30px}
h1{margin:0;font:800 calc(112px * var(--name-k))/1 var(--f-heading);letter-spacing:-.01em;white-space:nowrap}
p{margin:26px 0 0;font:700 40px/1.1 var(--f-heading);letter-spacing:.12em;text-transform:uppercase;color:var(--accent);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}`,
      },
    },
  },
];
