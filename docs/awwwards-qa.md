# Awwwards QA — Embergrove redesign (v0.1.9)

Evidence for the `/awwwards` (option 5) + `/jury` (option 4) loop on Minecraft Server Manager.
All screenshots, reports and raw audit output live outside the app source in `.jury/`.

- Baseline (v0.1.8): `.jury/baseline/`
- QA pass 1: `.jury/qa1/` (shoot: `shots/`, axe sweep of every sheet: `review/panes/`, story captures: `review/story/`, `review/metrics.txt`, `review/audit.txt`)
- Design plan and final system notes: `DESIGN.md`

## 1. Baseline — v0.1.8 before the redesign

| Check | Baseline |
|---|---|
| `audit.mjs` | 3 FAIL (no meta description, 0 `<h1>`, no `<main>`) · 11 WARN |
| axe (home, after JS) | 1 serious (`label-content-name-mismatch` on the brand button) |
| Console errors / failed requests | 0 / 0 |
| Desktop 1440×900 | LCP 572 ms · CLS 0.001 · 75 fps |
| Mobile 390×844 (4× CPU, slow 4G) | **LCP 5316 ms** · CLS 0.011 · 75 fps |
| Hover pairs | 5 sampled · 3 `colorOnly` (text-colour-only reactions) |
| Skip link | not first (first tab stop was the brand button) |
| Heaviest page (gz) | JS 241 KB · CSS 12 KB |
| Jury critic | Design 6.5 · Usability 5.5 · Creativity 6.5 · Content 5.0 → **overall 6.05** |

Baseline findings that drove the redesign: the app was a card dashboard with a hidden 3D model
(`BlockTour` rendered behind the panels and was clipped at 1440 px: the hero title split into
“Minecraf / t”), the three.js bundle loaded eagerly (5.3 s LCP on a throttled phone), the home had no
`<h1>`/`<main>`/meta description, and the old visual language had no point of view.

## 2. QA pass 1 — Embergrove (v0.1.9)

Environment: Windows, system Chrome (ANGLE / NVIDIA GT 730), `shoot.mjs` with its own mobile
throttling (4× CPU, slow 4G); production build served from `apps/desktop/dist` at `127.0.0.1:4410`.

| Check | Result | Target |
|---|---|---|
| `audit.mjs` | **0 FAIL · 0 WARN** | FAIL = 0 |
| axe — home (after JS) | **0 violations** (0 serious / critical) | none serious/critical |
| axe — every destination opened as a sheet (21 sheets + Home) | **0 violations** on any sheet (serious, critical, moderate, minor) | none serious/critical |
| Console errors / failed requests | **0 / 0** | 0 |
| Desktop LCP / CLS | **792 ms / 0** | — |
| Mobile LCP (LCP element = hero lede text) | **1356 ms** | < 2500 ms |
| Mobile CLS | **0.008** | < 0.05 |
| Scroll FPS desktop / mobile | 75 / 75 (monitor refresh cap) | ≥ 60 |
| Layout overflow (`overflowX`, offenders) | false / none, desktop & mobile | none |
| Tap targets under 24 px (mobile) | 0 | 0 |
| Reduced motion | `hiddenText` 0 · `moving` false · tour does not autoplay | complete quiet version |
| Hover pairs | 6 primary targets sampled · 0 `noHoverChange` · 0 `colorOnly` | every primary answers in the site's motion |
| Keyboard | skip link is the first tab stop; 16 stops on the home, every stop has a visible ring (`k-01..k-04`) | skip link first |
| Heaviest page (gz) | JS 169 KB · CSS 21 KB · HTML 2 KB (three.js `walk` chunk lazy-loaded, 79.5 KB gz) | JS < 300 KB gz |
| Mobile load event | 4259 ms (3D engine ready at ≈ 4.6 s on slow 4G; text and controls usable from ≈ 1.4 s) | loader/intro ≤ 2.6 s |

### Fixes made during QA pass 1

1. **CLS on throttled mobile (0.066 → ≤ 0.008).** The in-world place pins were laid out at the static
   position until the 3D engine loaded (~6 s on slow 4G) and then jumped onto the model. Pins are now
   `visibility: hidden` until `walk.ts` projects them (`pin.style.visibility = 'visible'`).
2. **Home chrome collision.** Entrance animations overrode the centring transforms of the chapter
   rail, destination dock and sheet dock. They now animate with centred keyframes; the hero, dock and
   rail occupy separate zones at 1440×900, 1240×780 and 390×844.
3. **Sheets over the living world.** When a sheet is open the home dock, hint and hero step out
   (`:has(.float-pane:not(.tucked):not(.closing))`), the sheet dock gets an opaque field, and the
   Showcase card is compacted inside a sheet so the orbiting model and its caption stay in frame.
4. **Landmarks.** Sheet headers were `<header>` elements (duplicate banner landmarks). They are now
   `div.fp-head` with the same drag/double-click behaviour.
5. **Form names.** Eight page files had visible `<label>` text that was not programmatically
   associated with its control. Inputs/selects now carry explicit `aria-label`s (Create Server, Server
   Console, Players, Mobile Crossplay, Backups, AI Assistant, Remote Devices), so all 21 sheets are
   axe-clean at every impact level.
6. **Audit.** Added meta description, Open Graph/Twitter tags, 1200×630 `og-image.png`, `favicon.svg`,
   canonical, JSON-LD `WebSite`, `robots.txt`, `sitemap.xml`, a designed `404.html`, and a static boot
   shell in `index.html` with a real `<h1>`, `<main>` and enough real copy for search and slow first
   paints. The browser-preview notice was shortened to one compact status pill.
7. **Accessibility details.** `label-content-name-mismatch` fixed (brand button text is its name);
   icon-only buttons have `aria-label` matching `title`; skip link `.skip-link` → `#main-content`.

### Jury critic — pass 1

The earlier run retained measurements and captures but no independent numeric pass-1 card.
The comparison uses the recorded v0.1.8 baseline and the new release review.

## 3. Release checks, 31 December 2026

Evidence paths below are relative to the workspace directory `.jury/019/`. The desktop app
is a single document. Its 21 management sheets are opened by buttons. The web audit covers
the static shell, and the separate pane test opens every destination. The browser preview
uses in-memory examples and cannot verify a real server connection.

| Check | Release evidence |
|---|---|
| Static shell | `audit.txt` · 0 FAIL, 0 WARN. Static assets referenced by HTML total about 199 KB compressed in the audit. The separate camera chunk is about 80 KB gzipped. |
| Home on GT 730, ANGLE D3D11 | `verified/report.json` · 820 ms desktop LCP, CLS 0. Mobile 390 px, 4× CPU and slow 4G, 1388 ms LCP and 0.021 CLS, load event at 4453 ms. No blocking loader. |
| Motion and contrast | Scroll sampling 70 desktop and 75 mobile fps. These are browser frame samples and do not measure the 3D render loop or in-game FPS. Idle motion observed. Five hover targets moved, no color-only or unchanged primary targets. No missing text or continuing motion on reduced motion. Canvas contrast needs visual review. |
| Keyboard | The first Tab lands on ข้ามไปที่เนื้อหาหลัก. Enter was tested and moves to main. The English heuristic in shoot.mjs reports false for the Thai text. No invisible focus stops in the sample. |
| Sheets | `panes/panes.json` · Home + 21 panels, no axe violations, console errors or horizontal overflow in the main containers. Home does not open its own panel. |
| Six chapters | `story/d-stop-1.png` through `d-stop-6.png` · automatic and manual traversal, pause, exit, dashboard pin, focus after opening Worlds, minimize all, static WebGL fallback and Showcase passed in `Awwwards-Study/qa/check-019.mjs`. |
| Verification scope | Use `verified/report.json` for Home. An earlier capture in `shots/home` overlapped a rebuild and requested an obsolete JS hash. The isolated retry had no errors or failed requests. The subsequent preview event cleanup patch was covered by the interaction test. The 404 check is in `shots/404/report.json`. |
| Build | TypeScript, Vite, cargo fmt, clippy with warnings denied, workspace tests and NSIS passed. The network-dependent Modrinth test was ignored. Vite warns about a main chunk over 500 KB minified, approximately 181 KB gzipped. |
| Installed | Verified native v0.1.9 with the tested JavaScript bundle. Opened Showcase and chapter 04, exited to the island. Both instances were offline before and after installation. No Java processes or TCP listeners on 25565 or 25568. All three level.dat hashes matched. No gameplay or Android test in this release. |

Final installer SHA-256 `EE2E9B051499832B2DA9799CA0DD48FCC62BB3DFCF80AE712155958FB0547925`.

After the review, the missing-page probe returned HTTP 404 and the OG image returned HTTP 200, image/png. The targeted post-review test opened all three cabin action buttons and checked Backups, Horizon Solo, Console, Servers, Profiles and Mods. All six had zero axe violations and no horizontal page overflow. The Console fit 545 px of content into a 545 px viewport at the default window size. The wide audit and timing samples above refer to the review build.

## Embergrove v0.1.9 · Jury review

31 December 2026 · Independent model critic. This is an estimate unaffiliated with Awwwards.
The review covers the production home, error page, six tour stops and 21 management sheets.
The critic read the island as a Minecraft server control panel whose landmarks open tools.
That matches the intended navigation.

### Review before the final targeted corrections

| Criterion | v0.1.8 | v0.1.9 | Evidence |
|---|---:|---:|---|
| Design (40%) | 6.5 | 7 | verified/d-01-hero has distinctive lighting, composition and type. The backup and Horizon Solo tables showed awkward line breaks. |
| Usability (30%) | 5.5 | 7 | verified/m-01-hero retains core actions. Five hover pairs respond. Interior stops lost the outdoor action hierarchy. |
| Creativity (20%) | 6.5 | 8 | story/d-stop-1 through 6 turn the island and cabin into a spatial menu, with a distinct night scene. |
| Content (10%) | 5 | 7 | Monitoring, backups and console screens convey operational details. The interior needed more explanation. |
| Weighted score | 6.05 | 7.20 | Increase of 1.15 points. |

The skill's optional adjustment of +1.1, derived from just two winning websites, gives about
8.3 in its Site of the Day range. This calibration has not been validated for desktop apps.
The raw critic score is the comparison to use. There was no award submission or official rating.

| Developer area | Score | Evidence |
|---|---:|---|
| Semantics and SEO | 7 | audit.txt and two reports show single headings and distinct titles. The audit crawled a single shell. |
| Animation | 7 | Hover pairs have visible feedback. shots/404/d-90 frames do not demonstrate a continuous return. |
| Accessibility | 7 | No serious axe violations or moving content in reduced motion. 47 non-automated contrast checks on the home scene. k-01-focus shows the Thai skip link. |
| Performance | 8 | verified/report.json shows mobile LCP 1.388 s and CLS 0.021, 75 fps scroll sample, no blocking loader. |
| Responsive | 8 | Both mobile reports have zero undersized targets and no overflow. |
| Markup and metadata | 7 | Static audit has zero failures and warnings. The abbreviated output omitted confirmation of the OG fetch. |

### Ranked findings and disposition

1. Cabin navigation. Added chapter headings, concise descriptions and buttons for Server Manager, Profiles and Mods. The compact layout keeps the title and button. See polish/chapter-04 through 06.
2. Tables. Changed raw backup codes and timestamps to readable Thai text and kept column headings together. See polish/backups and polish/horizon.
3. Navigation density. The six-stop rail remains visible on desktop for direct access. It is hidden at narrow widths.
4. Phone hotspot spacing still merits real touch-device testing. The 390 px view was simulated.
5. Console. Sized the log to the pane and kept the action row in view with keyboard access to the scrollable log.
6. The separate web 404 still has a simple return link. It is outside normal Tauri navigation.
7. Verified the first Tab and Enter transfer to main. Canvas backgrounds still warrant human contrast review in motion.

The targeted fixes were functionally checked after scoring. No points were added for them.
Still images cannot establish audio quality or motion feel. Browser records use sample data.
Actual Windows screenshots were captured separately.
