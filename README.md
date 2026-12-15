# Graphics Studio

Make on-brand graphics for any brand: social posts, blog headers, short videos, merch and print, and speaker slide and document templates. Add your brands (logo, colours, fonts, details and written brand instructions), pick one, and describe what you need in a chat. The AI designs it in your brand, and you fine-tune it on a canvas.

## Run it

```bash
npm run setup   # first time only: installs packages + headless Chromium for export
npm run dev     # http://localhost:3210
```

Generation uses your local **Claude Code CLI** (`claude`) and its existing login, so no API key is needed. You can also connect the Claude API, ChatGPT, Gemini or any OpenAI-compatible service (see [Connections](#connections)).

## Quick start

1. Open **Brands** in the sidebar and click **+** to add your brand.
2. **Name & logo:** upload your logo. A white version is optional; without one, the logo is turned white on dark designs.
3. **Colours:** set the eight core colours. *Primary* is for headlines and dark backgrounds, *secondary* for icons and chips, *accent* for highlights and key words. *Dark*, *light*, *text*, *muted* and *white* complete the palette. Add extra brand colours if you have them.
4. **Fonts:** pick a font for headings, big headlines, short labels and body text. To use any font from Google Fonts, type its name and click **Add font**; it's downloaded into the app so exports never depend on the internet.
5. **Details:** add your tagline, website and social accounts (and dates and venue if you're promoting an event).
6. **Brand instructions:** write your brand guidelines: voice, logo rules, colour use, typography, imagery, layout, and facts to reuse. Start from the template and fill in the blanks. Add short **must-follow rules** too.
7. **Save**, then go to **Create** and describe a post, e.g. *"Announce our spring sale: 20% off everything until 31 March"*.

## Brands

- **Several brands, one active:** the brand switcher at the top of the sidebar picks the **active** brand. New posts, videos, merch and document templates use it, and the Posts and Videos pages show its work.
- **Each post keeps its brand:** a post is always shown, edited and exported in the brand it was made with, even after you switch brands.
- **Everything the AI knows comes from the brand:** before every design, refinement, self-check, caption and video script, the AI reads that brand's instructions first, then its logo, details, palette and fonts. The instructions override the AI's defaults, so chat requests can stay short.
- **Light, dark and mixed looks** are made automatically from the core colours, so every template works in every brand.
- **Brand guard:** the server enforces the brand on everything the AI writes. Colours outside the palette are snapped to the nearest brand colour, other fonts are replaced, and only images from `/assets` are allowed.
- **History:** every save of the instructions keeps the previous version (**Previous versions**).
- **Delete a brand** from *Name & logo* (you type its name to confirm). Its posts stay and open with the active brand. You can't delete the last brand.

### Export and import a brand

- **Export** (in the brand's header) downloads one `<brand>.brand.zip` with everything the brand needs: its settings, instructions and their previous versions, logo files, and the files of the fonts it uses.
- **Import** (the ⇪ button above the brand list) adds a `.brand.zip` to this copy of the app, e.g. from your computer to the live app, or to a teammate's computer. Fonts the app doesn't have yet are added to its font library.
- When a brand with the same id is already there, choose **Replace it with this version** (to update it, e.g. after editing it locally) or **Add as a separate copy**.
- Every file is checked against its checksum before anything is saved. Posts aren't included: to move posts as well, use Settings → Backup & restore, or Push to live.

Brands are stored in `brands/<id>/` (`brand.json` and `guidelines.md`, with old versions in `history/`). Their logos are uploaded to `assets/brands/<id>/`. A **Sample Brand** ships with the app so you can try it straight away.

## Your work is safe

- Every post (its chat, every AI version, canvas edits, caption and accessibility results) is saved as a file in `data/designs/` the moment it changes. Brands, settings, templates and prompts are plain files too.
- Closing the app or coming back weeks later changes nothing. The AI needs no retraining, because it reads your brand and files on every request.
- Files are written atomically (temp file + rename), so shutting down mid-save can't corrupt a post.
- **Refreshing while the AI designs is safe.** The post is saved as soon as you send a message and the AI keeps working on the server; reload, switch pages or close the tab and the post picks the result up when you come back. If the app itself restarts mid-design, the post says so and offers your message again.
- **Nothing is deleted automatically.** Deleting a post needs a confirmation and moves it to **Posts → Trash**. "Delete forever" in the Trash asks you to type `DELETE`.
- **Backup & restore:** Settings → **Backup & restore** exports one compressed `.studio.zip` with everything: posts (including Trash), brands, logos, fonts, settings, prompts, templates, uploaded media, reference designs and the AI connections **including their API keys** (keep the file private).
  - **Replace** makes the app match the backup (best for moving to another computer or to Vercel). **Merge** only adds what you don't have yet.
  - You see what's in the backup before anything changes. Every file is checked against its checksum, and a *before-import* backup is saved first, so an import can be undone.
  - *Saved backups* (`data/backups/`) keeps the latest export and the states before the last 3 imports.

## Create (social posts)

Open **Create** and describe what you need.
- The AI either fills a library template or writes a new layout using the brand's logo, colours and fonts. Every design is shown in the brand's Light and Dark looks (add Mixed under Settings → Sizes & export).
- After generating, the AI looks at screenshots of its own result plus a measured accessibility audit and fixes problems such as clipped text. Turn this off in Settings for faster, cheaper drafts.
- **Creative mode** lets the AI propose its own concept while keeping the brand's colours, fonts, logo and accessibility rules (Settings → Creative mode).
- Keep chatting to refine ("make the headline shorter", "swap the photo"). **Undo** restores the previous AI version and **Save as template** adds a design to the library.
- **Favourites:** star a post (☆ next to its title) and the AI uses it as an example of the look to match for that brand.
- No CTA buttons: social images aren't clickable, so the AI writes actions as plain text (e.g. "Learn more at example.com") unless you ask for a button.

## Blog posts

**Blog posts** makes blog header images, kept separate from social posts.
- **One size only:** every size marked **Blog** in Settings → Sizes (Type column). Blog sizes are never offered for social posts.
- **Layout:** the image covers the design, with the title and a short summary on a panel. Give the title and summary in the chat (or just the topic), and attach a photo to use it. The rules live in `prompts/blog-system.md`.

## Videos

**Videos** (on a computer; it needs `ffmpeg`, `brew install ffmpeg`) makes short 9:16 videos for Reels, Stories and Shorts:
- Add scenes: upload images or video clips, or pick from your posts. Reorder them, and give each an optional caption, a length, a motion (slow zoom or pan for pictures), how it fits the screen and the transition to the next scene.
- The intro (animated logo, title and details) and outro (sign-off, website, social icons) are made from the video's brand. **Adjust layout** changes their spacing, text and logo size. Upload music if you like: it fades in and out.
- **Suggest text** writes the intro, captions and outro in one small AI call (no images are sent).
- **Render video** makes the MP4; then **Download MP4**.

Videos live in `data/videos/`, their media in `assets/video/`. Like posts, each video keeps the brand it was made with.

## Merch & print

**Merch & print** designs ID cards and badges (with names and QR codes), lanyards, T-shirts, bags, caps and other printables in the active brand, using its logos, colours, fonts and details. Ask the AI for new designs or start from the built-in ones, then download print-ready files.

## Document templates

**Document templates** gives presenters branded templates in the active brand:
- **Presentation:** slide templates at 1920 × 1080, each with title, about the speaker, agenda, section, bullets, text and image, code, key message and thank-you layouts.
- **Documentation:** A4 templates with cover, contents, chapter, code/figure/table and back cover pages.
- Every template comes in **Light** and **Dark**. **PowerPoint** and **Word** download editable files (the brand artwork is the background; the text is editable and uses the brand's fonts by name, so presenters should install them).
- **Speaker guidelines** lists the rules, brand colours and fonts, dos and don'ts and a submission checklist.

## Posts

Every post of the active brand, with its thumbnail, first prompt, category and dates. Search (press `/`), filter by type or **Starred**, and sort. The **Templates** tab shows the template library right inside Posts (search, filter by category, **Edit categories**, click one to open it). Tick several posts to **Download** them (choose variations, sizes, PNG or JPG, 1–3× resolution), push them to live, or move them to the Trash. From each card you can **Open**, **Duplicate**, **Download** or **Delete** a post.

## Templates

The **Templates** library (Posts → Templates) holds layouts the AI can fill without designing from scratch, shared by every brand (they use the brand's colour roles and fonts, so they look right in each one). A few starter templates ship with the app; **Save as template** on any post adds your own. Choose **Update an existing template** to change one in place (the previous version is kept in `templates/<id>/history/`).

## Edit on the canvas

Click any variation (or **Edit on canvas**) to open the editor.
- **Select** anything by clicking, from the **Layers** tab, or by right-clicking a spot to list everything there. **⌥-click** steps to the element underneath.
- **Move** by dragging (with snapping guides), with the arrow keys, or by typing X/Y. **Resize**, **rotate** and set the **width** with the handles or sliders. **Align** to the canvas or to each other.
- **Copy and paste between posts** (⌘C / ⌘V), duplicate (⌘D), **group** (⌘G / ⇧⌘G), lock, hide, and reorder layers.
- **Text:** double-click to edit (`*word*` = accent highlight, `~text~` = strikethrough); change size, weight, alignment, case, spacing and colour (brand palette only). Any text can become an **editable field**.
- **Images:** swap from the asset library or **Upload image**.
- **Undo/redo** with ⌘Z / ⇧⌘Z. Edits are saved when you press **Save** (⌘S) and apply to every variation and size. If you later refine the design in chat, the AI builds your edits into the new version.

## Social preview

On a post, switch **Graphics → Social preview** to see it as a LinkedIn, X, Instagram and Facebook post under your brand's name and logo, with live character counts for the caption and Story frames. **Suggest caption** writes one in a small AI call. Captions are saved and included in ZIP downloads (`caption.txt`).

## Attach files in the chat

Click **Attach** (or drag files onto the chat, or paste an image) to add photos, logos or reference designs. PDFs go to `reference-designs/`; images are filed into a matching `assets/` folder by the AI (people's photos are named after the person when you give the name). With a message, the AI also uses the files while designing. To change where things go, edit `prompts/attachments-system.md`.

## Accessibility check

Every design is measured in a real browser. The check flags decoration behind text, overlapping text, contrast below WCAG AA (4.5:1 body, 3:1 large), text smaller than 1.7% of the canvas, clipped text and text on photos. The AI's self-check must fix every issue in every size, and each variation shows an **Accessible** / **N issues** badge.

## Output quality helpers

- **Auto-fit:** text too long for its box is shrunk step by step (down to 60%) instead of clipped. Add `data-nofit` to an element to opt out.
- **Balanced line breaks:** headlines get balanced lines and paragraphs avoid a lonely last word.
- **Countdowns:** `{{daysUntil deadline}}` is recalculated every time a graphic is opened or exported.

## Connections

**Settings → Connections** lists the AIs the app may use, tried from top to bottom:
- **Claude Code** (your local `claude` CLI login, the default), **Claude (Anthropic API)**, **ChatGPT (OpenAI API)**, **Gemini** (free key from aistudio.google.com), or any **OpenAI-compatible service** (OpenRouter, DeepSeek, Groq, Ollama).
- Paste the key, **Load models**, pick the most capable one, then **Test connection**. Order the list with the arrows; with **"If an AI fails, try the next one"** on, a failed AI hands over to the next.
- Every AI gets the same brief: the brand's instructions, brand file, building blocks, template library, asset list and starred favourites. Its answer then goes through the brand guard, the accessibility check and its own visual review.

Connections are stored in `data/connections.json` (git-ignored). Keys can also go in `.env.local` (see `.env.local.example`). Optional: `CLAUDE_MODEL=claude-opus-5-5` and `CLAUDE_BIN=/path/to/claude`.

## Token usage

Each AI reply shows the tokens it used, each post shows its total, and every call is logged in `data/usage-log.jsonl`.

## Gallery

The **Gallery** manages the files designs use: **Design assets** (`assets/`) and **Reference designs** (`reference-designs/`). Browse, search, preview (with **where it's used**: posts, templates, brands), upload, organise and delete (to the Gallery trash, restorable).

## Running on Vercel

Vercel can't save files, so on Vercel the app keeps its data in a private **Cloudflare R2** bucket (or any S3-compatible store).
1. In Cloudflare: **R2 → Create bucket**. In its **Settings → CORS policy**, allow uploads from your app:
   ```json
   [{ "AllowedOrigins": ["https://your-app.vercel.app", "https://*.vercel.app"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
   ```
2. **R2 → Manage API tokens → Create API token** with *Object Read & Write* on that bucket.
3. In the Vercel project, set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`, then redeploy. For another S3-compatible store set `S3_ENDPOINT` (and `S3_REGION`) instead of `R2_ACCOUNT_ID`.
4. Move your work over: export a `.studio.zip` locally, then on the deployed app use Settings → Backup & restore → **Replace**.

On Vercel, screenshots and exports use a serverless build of Chromium. The Claude Code connection doesn't work there: use the Claude API, Gemini or ChatGPT. `STUDIO_STORAGE=fs|blob` forces the storage type.

**Team password:** set `APP_PASSWORD` in Vercel and redeploy. Everyone then signs in with that password and stays signed in for 7 days. Without it (e.g. on your computer) there's no sign-in.

**Push to live:** put the same `R2_*` settings in `.env.local` on your computer. The app still saves in the project folder, and **Posts → Push all changes to live** sends what you changed (posts, thumbnails, brands, templates, fonts and media) to the live app after showing a summary. AI connections and the usage log are never sent.

## Folder map

| Folder | What lives there |
| --- | --- |
| `brands/<id>/` | One folder per brand: `brand.json` (name, logos, details, palette, fonts, rules) and `guidelines.md` (brand instructions); old versions in `history/` |
| `config/settings.json` | Export sizes, variations, export quality, AI options and the active brand |
| `config/categories.json` | Post and template categories |
| `config/guidelines.default.md` | The starter brand instructions every new brand begins with |
| `templates/<id>/` | One folder per template: `meta.json`, `template.html`, `style.css` |
| `templates/_partials/` | Shared pieces: `base.css`, logo lockup, social bar |
| `assets/` | Brand logos (`assets/brands/`), fonts (`assets/fonts/`, listed in `fonts.json`), backgrounds, photos and uploads, served at `/assets/...` |
| `reference-designs/` | Designs the AI studies for inspiration |
| `prompts/` | AI system prompts: generation, creative mode, blog, self-review, captions, video, merch, file sorting |
| `data/designs/` | Saved posts (one JSON file each); `data/trash/` holds deleted ones |

## Add a template

1. Copy an existing folder, e.g. `templates/announcement` → `templates/my-template`.
2. Edit `meta.json`: `id` must match the folder name, `category` must be an id from `config/categories.json`, `slots` lists every editable field (`text`, `textarea`, `select`, `toggle`, `image`, `icon`, `list`, `date`) with a `default`, and `aiHints` tells the AI when to choose it.
3. Edit `template.html` (Handlebars): `{{headline}}`, rich text `{{rich body}}`, images `<img src="{{asset photo}}">`, icons `{{icon "mic"}}`, loops `{{#each items}}…{{/each}}`, the logo `{{> lockup}}`, social accounts `{{> socialBar}}`, and brand facts like `{{brand.name}}` or `{{brand.info.website}}`. Put `data-slot="<slot key>"` on elements so the editor can select them.
4. Edit `style.css`: size everything in `cqmin` (1% of the shorter side) so one layout works at every size; use only the theme colour variables (`--bg`, `--ink`, `--ink-accent`, `--text`, `--accent`, `--surface`, `--panel` …) and font variables (`--f-heading`, `--f-display`, `--f-condensed`, `--f-body`) so every brand and Light/Dark/Mixed work automatically; adjust per size with `[data-format="landscape" | "story" | "portrait" | "square"]`.
5. Reload the library. No restart needed.

## Export

PNG and JPG are rendered by headless Chromium (Playwright) from the exact HTML the preview shows, at 2× by default. **ZIP** has every variation at the current size; **All sizes** has every variation in every size.
