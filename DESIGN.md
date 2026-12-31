# DESIGN.md — Embergrove (v0.1.9)

Working file for the `/awwwards` redesign of Minecraft Server Manager. Kept in the repo so later
passes stay consistent. Written before the build; the QA verdicts live in `docs/awwwards-qa.md`.

## Phase 0 — Brief

- **Subject:** Minecraft Server Manager, a local desktop app (Tauri 2 + React 19 + Vite + three.js)
  that runs a real Minecraft: Java 1.21.11 Fabric server, a Geyser/Floodgate crossplay endpoint, worlds,
  mods, backups and profiles on the owner's own Windows PC.
- **Audience:** one owner-operator (Thai-speaking) and the friends who join the world. The app is used
  daily for quick checks and often left open on a second monitor.
- **Job of the app:** make a server feel like a place you visit, not a wall of controls; get from
  "how is the world?" to the right control in one move.
- **Language:** Thai first (UI copy is Thai with English nouns for technical things), matching the
  existing app.
- **Constraints:** offline fonts only (`@fontsource`, bundled); CSP allows only `'self'` +
  `cdn.modrinth.com` images; window is 1240×780 by default (min 960×640); GPU is a GT 730, so the
  WebGL layer must stay cheap; reduced-motion must be a complete quiet version; Windows has
  Animation Effects off, and the app lets the owner opt into full motion in Settings.
- **Assets provided by the owner:** the block island + walkable timber cabin already in the app
  (`island.ts` generates ≈ 10k voxels, `cabin.ts` builds the three.js scene), and two reference clips:
  (1) a real-time 3D architectural walkthrough with a sparse top nav, continuous camera glides and
  floating labels; (2) a dark "3D Website" gallery card whose artwork keeps orbiting with drifting
  clouds. Owner's instruction: apply `/awwwards` to the whole app, include the 3D model, and also do
  the `/jury` baseline → rebuild → re-score loop (option 4 + 5).
- **Assumptions:** version `0.1.9`; no new backend features; the existing IPC commands and page logic
  stay untouched, only the shell, the 3D home, the Showcase page and the visual system change.

## Phase 1 — Concept

Three concepts from different territories:

| | A. Embergrove — the world is the interface (place + material) | B. Lantern watch (name / role) | C. One block (formal system) |
|---|---|---|---|
| Idea | The app opens *inside* the world it runs. You travel to a tool instead of clicking a menu. | Every page is a watch-post at night; status is light: emerald = someone is home, amber = waking, red = alarm. | The entire UI is built from one 1:1 unit cube: grid, icons, radii and motion all step in 8 px blocks. |
| Layout rule | Full-bleed 3D stage; camera is the router; panels slide in as field sheets over the living scene. | Fixed dark board with one lamp illustration per page. | Strict 8 px lattice everywhere. |
| Motion verb | Glide (smooth rail dolly, settling stops). | Flicker and steady. | Snap and stack. |
| Anchor | The app ships its own Minecraft island and cabin; the owner asked for the walkthrough + 3D model. | The state beacon already exists. | Minecraft's voxel grid. |
| Signature | Glide Rail: an unbroken camera move from orbit, over the waterfall, through the door, to the workstation / library / chest, with chapter captions and the matching panel opening at each stop. | Lantern lights switching on as a server starts. | Everything snaps on an 8 px grid. |
| Portability (lower is better) | 2 | 4 | 3 |
| Fit / Feasibility | 5 / 4 | 3 / 4 | 3 / 5 |

**Pick: A — Embergrove.** It is the only concept that uses the asset no other product has (the
island + walkable cabin), it answers both reference clips (the rail walkthrough and the orbiting
showcase card), and it still holds the real controls: every tool is a place in the cabin or on the
island, and every panel is a real, working sheet. From B we steal the light-as-status idea: the
server beacon is a warm lantern dot that the whole shell reads from. From C we steal the "block"
hover: buttons sit on a 3 px solid base and press down like a key cap.

### Concept card

```
Idea:        The app opens inside the Minecraft world it runs; every control is a place you glide to.
Metaphor:    A lanter-lit grove at dusk: pine ground, warm paper ink, ember light.
Signature:   The Glide Rail — one unbroken camera move orbit -> waterfall -> porch -> through the door
             -> workstation -> library -> chest, with chapter captions and the matching panel one click away.
Emotion:     "This is my world, and it is alive right now."
Motion verb: Glide — slow eased dolly moves with gentle bank; UI settles like paper; buttons press like key caps.
Screenshot:  The cabin doorway at the end of the glide, chapter caption bottom-left, destination
             chips along the bottom, and the workstation glowing inside.
Idle rule:   The world never freezes: slow orbit drift outside, water/smoke/dust keep moving, lantern
             flicker; under reduced motion or Performance mode the drift stops (documented decision).
```

### Genericness test

"If I gave 'redesign my server manager app' to a generic model, would it land here?" No: it would
produce a dashboard grid of cards on a dark gradient. Changed on purpose: no card dashboard on the
home; the front page is the world itself, the navigation is a rail of chapters and in-world labels,
the Showcase page is an orbiting 3D poster card, and the workspace keeps the world behind glass
panels instead of replacing it.

## Phase 2 — Art direction

### Palette (named roles)

| Role | Value | Use |
|---|---|---|
| ground | `#0b1f19` | App field (pine ink) |
| raised / paper | `#103127` | Cards, sheets, rails |
| ink | `#f6f0e1` | Primary text (warm paper white, 14.8:1 on ground) |
| muted | `#a6c1b1` | Secondary text (7.4:1 on ground) |
| line | `#2a5647` | Hairlines, borders (solid), `color-mix(ink 12%)` for soft |
| accent (ember lantern) | `#ffb37a` | Primary action, active chapter, focus ember |
| accent-ink | `#22130a` | Text on accent (9.6:1) |
| emerald signal | `#86efbf` | Online / success only |
| amber / danger | `#ffd58a` / `#ff9d90` | Starting / failed |

Day ("Dusk", default) sky for the stage: `--sky #143a30 → --far #2a6f58`, cloud `#f2dcb8`, sun
`#ffb37a`. Night ("Midnight", `data-sky=night`): ground `#07160f`, sky `#0a2130 → #1d4553`, moon
`#fff1cc`. Both modes are designed; `data-sky` flips the tokens and the three.js lights.

### Type

- **Display:** `Anuphan Variable` (Cadson Demak, Thai + Latin, 100–700, bundled via `@fontsource-variable/anuphan`).
  Thai and Latin share one voice at 56–132 px, weight 700, tracking −0.035em (Latin) / −0.01em (Thai),
  leading 0.95. Display type is the poster: server name, chapter titles, page titles, big numbers.
- **Body / UI:** `Noto Sans Thai Variable` 14–17 px, 1.55 leading, max 62ch for prose.
- **Mono meta:** `ui-monospace, 'Cascadia Mono', Consolas` at 10.5–12 px, uppercase, tracking 0.14em
  for coordinates, ports, versions, chapter indexes (01–06).
- Fluid scale: `--t-hero: clamp(56px, 7.4vw, 118px)`, `--t-h1: clamp(34px, 4vw, 60px)`,
  `--t-h2: 30px`, `--t-body: 15px`, `--t-meta: 11.5px`.

### Grid & rhythm

12 columns, 24 px gutter, page padding `clamp(20px, 3.4vw, 44px)`. Home is a corners frame:
brand top-left, server + status top-right, chapter list right edge, hero bottom-left, destination
chips bottom-centre, hint bottom-right. Workspace: 248 px index rail + scroll page.

### Shape & motion

- One radius rule: **controls 12 px, sheets/cards 20 px, overlays 28 px, pills only for status/chips.**
- Hover = "key cap": rests on `0 3px 0 <shade>`; hover lifts `translateY(-2px)` + `0 5px 0`,
  floods ember; active presses to `0 1px 0`. Nav rows: index numbers + ember bar draws in.
- Easing family `cubic-bezier(.22,.9,.26,1)`; micro 180 ms, sheets 320 ms, camera glides 3.2–6 s.
- Reduced motion: no drift, no rail autoplay, no animated particles; chapter jump is instant.

### Composition plan

```
HOME (outside)                             HOME (gliding / chapter)           WORKSPACE
┌──────────────────────────────────────┐   ┌────────────────────────────────┐   ┌──────┬─────────────────────┐
│ ✦ brand      [server ▾]  ◉ online ≡ │   │ ✦ brand  [server ▾]  ◉  ≡    │   │ 01 ● │ h2 Page title       │
│                                      │   │                                │   │ 02   │ p  description      │
│        (full-bleed live island)      │   │   (camera on the rail)         │   │ 03   │ ┌─────────────────┐ │
│         · floating place labels      │   │       03 / 06                  │   │ ...  │ │ cards / lists   │ │
│                                      │   │   The Workstation              │   │      │ └─────────────────┘ │
│                                      │   │   one line about the stop      │   │      │                     │
│ 01–06                                │   │   [เปิดแผงนี้ →]  [หยุดทัวร์]   │   │      │                     │
│ SERVER NAME (display, huge)          │   │                                │   │      │                     │
│ meta line ·───────                    │   ├────────────────────────────────┤   │      │                     │
│ [เข้าบ้าน] [เริ่มทัวร์]  chips……      │   │ chips: Servers · Worlds · Mods  │   │      │                     │
└──────────────────────────────────────┘   └────────────────────────────────┘   └──────┴─────────────────────┘

SHOWCASE (3D World page)                    CARDS / MODS / PACKS
┌──────────────────────────────────────┐   ┌───────────┐ ┌───────────┐
│ 3D WORLD  ·  eyebrow                  │   │ logo      │ │ logo      │
│ Minecraft Server Manager  (display)   │   │ Title     │ │ Title     │
│ ┌──────────────────────────────────┐  │   │ by author │ │ by author │
│ │ ● LIVE WORLD          3D World   │  │   │ desc 2 ln │ │ desc 2 ln │
│ │      (orbiting island, clouds)   │  │   │ ↓ 310.5M │ │ ↓ 200M   │
│ │ Survival Fabric · 1.21.11   ↗    │  │   │ [ติดตั้ง] │ │ [ติดตั้ง] │
│ └──────────────────────────────────┘  │   └───────────┘ └───────────┘
│ 01 เกาะ · 02 บ้าน · 03 โต๊ะทำงาน      │
└──────────────────────────────────────┘
```

## Phase 3 — System notes (as built)

- Stack: **existing project stack** (React 19 + Vite + Tauri + three.js). The skill's engine/GSAP
  suggestions were not imported: the app is a desktop bundle with a strict `'self'` CSP and an
  existing three.js renderer. Motion is CSS transitions/keyframes + the existing
  `requestAnimationFrame` loop in `walk.ts`; fonts are bundled through `@fontsource-variable`
  (`anuphan`, `noto-sans-thai`) because the CSP forbids any font CDN.
- New files: `src/styles/wilds.css` (token layer + every visual override, loaded last),
  `src/components/ShowcasePage.tsx` (orbiting 3D card), `public/{favicon.svg,og-image.png,robots.txt,sitemap.xml,404.html}`,
  `DESIGN.md`, `docs/awwwards-qa.md`.
- Changed:
  - `src/main.tsx` — Anuphan + Noto Sans Thai imports, `wilds.css` last (Gabarito removed).
  - `src/components/walk.ts` — `STATIONS` re-authored as six chapters:
    01 orbit of the grove, 02 orbit at the waterfall (`yaw −0.3, pitch 0.3, zoom 1.55`), 03 orbit of the
    porch (`yaw 0.06, pitch 0.13, zoom 2.25`), 04 workstation pose inside the cabin
    (`−1.75, 1.6, −1.5`, facing the monitor), 05 library pose (`−1.8, 1.62, −1.5`, yaw 0.86),
    06 chest pose (`−1.0, 1.55, −1.55`, yaw −0.38, pitch −0.16). Added `goto(index)` (glide from the
    current pose), `station(index | null, arrived)` as the 6th callback of `startWalk`, idle orbit
    drift (off under reduced motion / Performance), and `activate`/`playTour`/`stopTour`/`jumpTo`/`goto`
    on the no-WebGL 2D fallback. Pins are only made visible once projected (`style.visibility = 'visible'`)
    so they never shift layout before the engine loads. `Tool` now includes `'players'`.
  - `src/components/BlockTour.tsx` — rewritten as the full-bleed Embergrove overlay: top bar (brand,
    server switch, state beacon, theme, “เมนูทั้งหมด”), right chapter rail (“บทของโลก · GLIDE RAIL · 06”,
    play/stop tour), bottom-left hero (h1 = selected server name, or chapter number/title/line/CTA while
    a chapter is held), bottom destination dock (Servers · Worlds · Mods · Players · Console · 3D Showcase),
    bottom-right cues + island plan toggle (`renderIsland`), floating place pins, inside-the-cabin room
    guide and room actions. three.js is loaded with `import('./walk')` after first paint.
  - `src/components/ShowcasePage.tsx` — the “3D World” gallery card: same island/cabin via `startWalk`
    on the card canvas; orbit drift in Balanced/Visual (still under reduced motion), drag/wheel to turn
    and zoom, Enter walks in, 2D fallback label, LIVE WORLD badge, 3D World chip, server caption,
    six-chapter legend.
  - `src/app/App.tsx` — `showcase` page added to `PageId`/`NAV_ITEMS` (02, `Boxes` icon; 22 entries with
    Block Tour); home chrome passed into `BlockTour`; skip link, `#main-content`; drawer restyled as a
    centred menu sheet; nav rows numbered 01–22; `side-foot` version label v0.1.9; compact browser notice.
  - `src/components/Desktops.tsx` — sheet header is `div.fp-head` (no duplicate banner landmark).
  - `src/pages/*` — explicit accessible names on previously unlabeled controls (see QA doc); no logic changes.
  - `src/components/{cabin,ObjectSettings}.tsx` — `'players'` added to the `Tool` union and labels.
  - `index.html` + `public/*` — meta description, OG/Twitter, 1200×630 `og-image.png`, favicon, canonical,
    theme-color, JSON-LD `WebSite`, designed 404, robots, sitemap, and a static boot shell (`<main><h1>`)
    that paints before the bundle executes.
- Tokens in practice (`wilds.css`): ground `#0b1f19`, raised `#103127`, field `#0a231c`, ink `#f6f0e1`,
  muted `#a6c1b1`, line `#2a5647`, accent `#ffb37a`, accent-ink `#22130a`, emerald `#86efbf`,
  amber `#ffd58a`, danger `#ff9d90`; legacy Squeeze variable names are aliased so untouched page
  stylesheets inherit the palette. Night (`[data-sky='night']`): ground `#06140f`, raised `#0a211b`,
  sky `#0a2130 → #1d4a58`, moon `#fff1cc`.
- Type in practice: `Anuphan Variable` display (hero `clamp(54px, 7.2vw, 118px)`, Thai/`is-thai` and long
  names have their own steps), `Noto Sans Thai Variable` body 15px/1.55, mono meta 11.5px tracked.
- Responsive: rail hides ≤ 980 px (tour play moves into the dock), beacon/server switch drop ≤ 760 px,
  hero/dock re-flow at ≤ 620 px with the dock as a centred scroll-snap-free pill row; sheets are 900×690
  on desktop and shrink to `min(900, 70vw) × min(690, 77vh)` with the sheet dock as a compact tab bar.
- Quality modes: `[data-visual-mode='performance']` removes backdrop filters and flattens sheets;
  `[data-reduced-motion='true']` (or OS reduce, unless the owner forces motion in Settings) stops all
  home animation, drift and tour autoplay — chapter jumps become instant camera cuts.
- 404/SEO/OG: the app is a single-window Tauri bundle, so the audit’s static-HTML items are answered
  in `index.html` and `public/` and are verified against the production build (`audit.mjs` 0 FAIL,
  0 WARN; axe 0 violations on home and on every sheet).
- Final measurements, the jury critic verdicts and the installer check live in `docs/awwwards-qa.md`.

## Release notes for the design, 31 December 2026

The shipped version supersedes a few prototype details above. The waterfall uses yaw −0.50,
pitch 0.32 and zoom 1.78. The six mobile shortcuts form two rows. When windows are minimized
their dock keeps a separate bottom row so the cabin exit remains accessible at 960 × 640.
The roof pin opens Dashboard. The door enters the cabin. Tour playback advances the active
chapter at the start of each camera move. Reduced motion advances by explicit button press.
The 3D Showcase badge uses the selected server's runtime state. The decorative 24H label
was removed. Without WebGL the fallback offers an island map, chapter controls and direct
server management. The browser preview uses in-memory sample data. Native Tauri reads
the user's existing servers and does not initialize the preview backend.
