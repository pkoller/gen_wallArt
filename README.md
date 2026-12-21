# Wall Art Generator

A browser tool for designing 3D-printed parametric wall art. A panel is a grid of
small pieces (a base plate with a leaning, faceted blade on top). Patterns drive
each piece's height, lean direction and colour, and the tool exports a ready-to-print
kit: one 3MF per colour plate, wall tiles that hold the pieces, maps and templates.

Everything runs client-side. There is no server, account or build step.

## Features

- **Panel:** rectangle, oval, hexagon or arch; 25–100 mm pieces.
- **Grids:** hexagons, squares, triangles, the aperiodic monotile ("hat", Smith et al. 2023)
  and four pentagon tilings (houses / type 1, Cairo / type 4, trihex / type 3,
  floret / type 5). New grids have the same area per piece as the hexagon of
  the same piece size.
- **Voronoi grid:** organic cells (Poisson-disk seeds, weighted Lloyd relaxation)
  with Regularity, Size variation (bigger and smaller pieces in one design, from
  about 1/3 to 3x the piece size, never under 18 mm), a size pattern (patches,
  small in the centre, gradient, or following the surface) and a cell-layout seed.
  Blades, click pins and numbers scale with each piece.
- **Patterns:**
  - height: rings, waves, ripple, dome, ramp, noise, spiral (1–12 arms), image
  - lean: fixed, radial, inward, swirl, flow, follow the surface, random (radial,
    inward and swirl turn around their own lean centre; it also slides the flow)
    — *Bendy* turns the lean into a bend: the blade stands upright at its base
    and curves towards the pulled tip, like rubber
  - colour: by height, rings, stripes, noise, direction, random, image
- **Blades and base plates:** every base plate is its grid cell (thickness and
  size adjustable) and every blade starts right on it (footprint size), with a
  tip cut for flat tops and concavity for hollow or bulging sides. *Tip count*
  2–6 turns a blade into a crown: its top splits into that many points with V
  notches between them (*Notch depth*, from none down to the base plate; *Tip
  spread*, how far out the points sit). *Tip roundness* makes every tip blunt
  and dome-like instead of a sharp point. Blades that
  would touch a neighbour are shortened automatically. With a tip cut, *Smooth tops*
  tilts every flat top so its corners follow a smooth surface through the tips
  around it; at tip cut 1 the corners also meet their neighbours' (in place and
  height, keeping the gap), so the tops form one closed, flowing, faceted surface
  instead of separate spikes.
- **Palettes:** 12 built-in palettes plus your own colours. Save your own presets;
  the four built-in presets are locked.
- **Filament makers:** under the colour mode, pick RGB (any colour), Bambu Lab,
  ELEGOO, eSUN, SUNLU, Extrudr, Prusament or Polymaker (incl. Panchroma), or *Mix makers…* and tick several. The palette moves to the
  nearest real PLA colours of those makers (CIEDE2000, weighted so colourful
  tones stay colourful; different colours stay different, dark-to-light order kept), palette presets and Randomize do the same, and each colour gets a
  drop-down of the makers' colours by product line; the wall tiles get their own
  colour field and filament drop-down there too. Matte, glossy, silk,
  translucent and two-colour filaments show their finish in the preview, and
  the print kit names them. Colour lists: Bambu Lab from Bambu Studio's
  official colour codes, the others from the Open Filament Database
  (`src/filament-brands.js`, reference colours, not measurements).
- **Print kit (.zip):**
  - one 3MF per colour plate (Bambu Studio), every piece numbered and
    with its number recessed into the back
  - modular wall tiles sized to the build plate, with countersunk screw holes,
    click pins (a barbed sleeve with four springy fingers, standing in a moat in the tile; two per piece from 50 mm up, plus key pin);
    the tiles click into each other with springy tabs, a fine ridge along the whole seam and flat locking pins
    (two tabs per seam, three on long ones; bow-tie connectors only where there is no room for a tab); a keyhole in the top-centre tile, right above the centre of
    mass, to hang the panel on one nail
  - optional light frame (LED backlight): a box behind the panel that the tiles click onto,
    with room for an LED strip on its inner side, so translucent tiles glow; the preview shows the
    light, with a switch for the light in the room
  - plate maps, a 1:1 assembly map, and a README with mounting steps
  - optional 1:1 wooden-board cutting template (full size and A4 pages)
- **Filament estimate** from wall thickness, top/bottom thickness, infill and material,
  per colour and for the tiles.
- **Preview extras:** wooden board (shape, thickness, margin, wood type) and a
  person for scale.
- **Design in the URL:** every setting that differs from the defaults is kept in
  the address (`#v=1&width=650&palette=203a35-527166-…`). *Share* copies a link to
  the exact design; the ← / → buttons next to Randomize (and the browser's) step through earlier
  designs (one step per finished change, not per slider pixel). A link wins over
  the design autosaved in the browser. A picture is in the link as a short
  reference (`shapePic`, `pic`): a built-in preset's picture always (e.g. the
  Ice cream cone), your own picture once *Share* has stored it on the server
  (the link then loads it from `/api/picture`; anyone with the link can see it).

## Run locally

ES modules need to be served over HTTP (opening `index.html` as a file will not work):

```bash
node serve.mjs
```

Then open http://localhost:5173. Any static server works, e.g. `npx serve .`.

## Tests

The tests use Node's built-in test runner (`node:test`), no framework to learn.
The site itself still needs no build step and no `npm install`; `three` is a
dev dependency only so the tests can load the export code.

```bash
npm install     # once
npm test        # all tests (about a minute)
npm run test:watch
```

- `test/designs.js`: the designs the tests run on (defaults + every built-in
  preset without a shape picture; those need a browser canvas).
- `test/tiles.test.js`: wall tiles and bow-tie connectors (every piece on one tile, no
  overlapping pockets, every clip the same length, ...).
- `test/joints.test.js`: the click-in tabs on the real solids (no overlap, the spring
  passes, the nose and the locking pin hold, the panel is one piece).
- `test/export.test.js`: build plates of the print kit.

GitHub Actions runs `npm test` on every push to `main` and every pull request
(`.github/workflows/test.yml`). When a bug turns up in a print, add a test
that fails on it first, then fix it.

## Deploy to Cloudflare Pages

The site is plain static files.

1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git, and pick this repository.
2. Build settings: **Framework preset** None, **Build command** empty, **Build output directory** `/`.
3. Deploy.

Or from the command line with Wrangler:

```bash
npx wrangler pages deploy . --project-name wall-art-generator
```

Libraries load from CDNs at runtime: three.js 0.160 and manifold-3d 2.5.1
(jsDelivr), JSZip 3.10.1 (cdnjs). The first visit needs internet access for
them; after that the service worker keeps them (see below).

## Install as an app (offline)

The site is an installable web app (`manifest.webmanifest`, `sw.js`, `icons/`).
After one visit with internet, everything runs offline: designing, the 3D
preview, Save / Load, PNG, assembly map and the full print kit. Only the
"Request this print" button needs a connection (it hides itself offline).

- **Android (Chrome):** open the site, menu ⋮ → *Install app* (or *Add to Home screen*).
- **iPhone / iPad (Safari):** open the site, Share → *Add to Home Screen*.
- **Desktop (Chrome / Edge):** the install icon at the right of the address bar.

`sw.js` loads the app's own files network-first (updates arrive on the next
start when online) and the versioned CDN libraries cache-first. When you add a
file under `src/` or change a library version, add it to the lists in `sw.js`
and bump `CACHE`.

## Usage statistics

**Visitors:** in the Cloudflare dashboard open the Pages project → Metrics →
Web Analytics and enable it. Cookieless, no code needed.

**Exports:** every Download print kit, Save and Screenshot click sends
the design settings to `functions/api/export.js` (a Pages Function), which
stores them in a D1 database. Stored per export: time, button, piece count,
the settings JSON (with the file name for Save) and a small JPEG of the art
(about 6–30 KB). No IP, user agent or cookie. Nothing is sent from `localhost`.
Until a database is bound, the endpoint answers 503 and the app carries on as normal.

**Pictures:** when a design uses a picture (Image silhouette shape, or a photo
for the height / colour pattern), the app first sends that picture to
`functions/api/picture.js`, which keeps it in the `pictures` table, once per
picture (keyed by its SHA-256). The export's settings then carry the key
(`shapeImageRef`, `imageRef`; a built-in preset picture is stored as its path,
e.g. `presets/burger.png`). The original file is kept as it is; only a picture
over about 1.3 MB is redrawn at up to 2048 px first, which still gives the same
design (the app reads pictures at 420–512 px). At most 300 new pictures are
stored per 24 hours. The list of pictures is never public: the gallery reads
them (owner only), and a shared link loads just the one picture it names
(`GET /api/picture?ref=`). Print requests carry the same keys. Because visitors' pictures are now stored, the
privacy notice should say so.

One-time setup:

1. Workers & Pages → D1 SQL database → Create, name it `wallart`.
2. Pages project → Settings → Bindings → Add → D1 database: variable name
   `DB`, database `wallart`. Do it for Production (and Preview if you like).
3. Redeploy (Deployments → … → Retry deployment, or push a commit).

The `exports` table is created on the first export. Query it in the D1
console:

```sql
-- exports per button
SELECT action, COUNT(*) FROM exports GROUP BY action;
-- per day
SELECT date(ts) AS day, COUNT(*) FROM exports GROUP BY day ORDER BY day DESC;
-- most used shapes and sizes
SELECT json_extract(settings, '$.shape') AS shape, json_extract(settings, '$.width') AS w,
       json_extract(settings, '$.height') AS h, COUNT(*) AS n
FROM exports GROUP BY shape, w, h ORDER BY n DESC LIMIT 20;
-- the latest designs (copy a settings value into a .json file and Load it)
SELECT ts, action, pieces, settings FROM exports ORDER BY id DESC LIMIT 20;
```

### Gallery (owner only)

`/gallery/` shows every export as a card: preview, size, shape, colours,
piece count, file name. **Open** loads the design into the generator in a new
tab, with its picture, **JSON** downloads it with its picture embedded (the
same file Save writes, so Load opens it), **Shape pic** / **Picture** download
the picture itself, **Delete** removes the entry (the picture stays, other
designs may use it).

Exports made before pictures were stored show *picture not stored*. Open one,
then pick the same picture again under *Shape image* (or *Image*): the
generator takes it as that design's own picture, keeping the saved size,
colours and placement, so the design comes back exactly as it was. It reads from
`functions/api/exports.js`, which only answers requests that carry a valid
Cloudflare Access login token (checked in `server/access.js`). Without the
setup below it answers 503, so the data is never public.

One-time setup:

1. Cloudflare dashboard → **Zero Trust**. The first time, pick a team name
   (your login page becomes `<team>.cloudflareaccess.com`) and the Free plan.
2. Access → Applications → **Add an application** → Self-hosted.
   - Name: `wallart gallery`, session duration e.g. 1 month.
   - Add two public hostnames: `gen-wallart.pages.dev` with path `gallery`,
     and `gen-wallart.pages.dev` with path `api/exports`.
   - Policy: Action **Allow**, Include → **Emails** → your email address.
     Login method: One-time PIN (a code is emailed to you).
3. Open the new application and copy its **Application Audience (AUD) Tag**.
4. Pages project → Settings → **Variables and Secrets** (Production) → add
   `ACCESS_TEAM` = your team name and `ACCESS_AUD` = the AUD tag.
5. Redeploy. Then open `https://gen-wallart.pages.dev/gallery/`, enter your
   email, and the code you receive.

## Print requests

The orange **Request this print** button (bottom right of the 3D view, with an
estimated price range from `src/pricing.js`) opens a form: name, email,
city/country, message and a consent tick box, plus the current design with a
preview picture. `functions/api/request.js` stores the request in D1 (table
`requests`) and emails it to you. The email has the design attached
(`design.json`, open it with Load) and its Reply-To is the customer, so you can
answer straight from your mailbox. All requests are also listed in the gallery
under **Print requests** (`/gallery/#requests`).

The button only appears once the setup below is done (`GET /api/request`
reports `enabled`).

**Protection against mass sending**

- Cloudflare **Turnstile** (bot check) on every request; tokens are single-use
  and verified on the server.
- A hidden trap field that only bots fill in.
- Field and body size limits.
- Hard caps per 24 hours, whatever happens: at most **25 emails** and
  **200 stored requests** (`MAX_EMAILS`, `MAX_STORED` in `request.js`).
  Beyond 25 the requests are still stored (marked "not emailed" in the
  gallery); beyond 200 the form says "try again tomorrow".
- The email key is only on the server, never in the page.

**One-time setup**

1. **Turnstile:** Cloudflare dashboard → Turnstile → Add widget. Hostname
   `gen-wallart.pages.dev`, mode Managed. Copy both keys.
2. **Email, option A (recommended): Resend.** Sign up at resend.com with the
   address that should receive the requests, then API Keys → Create API key
   (sending access). Without your own domain Resend sends from
   `onboarding@resend.dev`, and only to your own account address, which is
   exactly what this needs.
   **Option B: Web3Forms** (as on the Knochenwerk site): use an access key
   instead. Plain text email, no attachments; the free plan may refuse
   server-side sending, in which case requests are still stored in the gallery.
3. Pages project → Settings → Variables and Secrets (Production):

   | Name | Type | Value |
   | --- | --- | --- |
   | `TURNSTILE_SITE_KEY` | Text | Turnstile site key |
   | `TURNSTILE_SECRET` | Secret | Turnstile secret key |
   | `RESEND_API_KEY` | Secret | Resend API key (option A) |
   | `REQUEST_TO` | Text | your email address, the Resend account address (option A) |
   | `REQUEST_FROM` | Text | optional, only with your own verified domain in Resend |
   | `WEB3FORMS_KEY` | Secret | Web3Forms access key (option B, instead of Resend) |

4. Redeploy.

The form collects personal data (name, email), so the site should have a
privacy notice (Datenschutzerklärung) and, if it is commercial, an imprint.

## Project layout

| Path | What it does |
| --- | --- |
| `index.html`, `style.css` | Page and styles |
| `src/main.js` | UI, 3D preview, presets, wiring |
| `src/filaments.js`, `src/filament-brands.js` | Own filaments, maker colour lists (Bambu Lab, ELEGOO, eSUN, SUNLU, Extrudr, Prusament, Polymaker), nearest-filament matching |
| `src/layout.js` | Grid, panel shapes, per-piece parameters, no-touch check, defaults |
| `src/tilings.js` | All grids as cell outlines (hat substitution after Kaplan's hatviz) |
| `src/fields.js`, `src/noise.js` | Height / lean / colour patterns, seeded noise |
| `src/shapes.js`, `src/geometry.js` | Blade and base outlines, piece meshes |
| `src/csg.js` | Solid modelling (manifold-3d): back numbers, click sockets |
| `src/tiles.js` | Wall tiles, screw holes, pins, bow-tie connectors, keyhole hanger |
| `src/joints.js` | Click-in tabs, ridge and locking pins between the tiles |
| `src/lightframe.js` | Light frame for LED strips behind the tiles |
| `src/glow.js` | The LED light in the preview |
| `src/export.js` | Plate packing, 3MF writer, maps, filament estimate, print kit |
| `src/board.js`, `src/template.js` | Wooden board preview and its cutting template |
| `src/human.js` | Scale figure |
| `serve.mjs` | Tiny local static server |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installable app: manifest, offline cache, app icons |
| `functions/api/export.js` | Cloudflare Pages Function: anonymous export counter (D1) |
| `functions/api/exports.js`, `server/` | Owner-only gallery data and pictures, Access token check, table setup |
| `functions/api/picture.js` | Keeps the picture a design was made from (D1 `pictures`), so it can be recreated |
| `functions/api/request.js` | Print request form: Turnstile check, daily caps, email (Resend or Web3Forms) |
| `src/pricing.js` | Estimated price and production time shown next to the button: all rates in one place; `printing` picks your own printer, a print farm, or `auto` (the farm for big panels) |
| `src/randomize.js` | Randomize: per block (the small dice) or all blocks from the default preset |
| `gallery/` | Owner's gallery of exported designs |
| `src/filename.js` | Suggested file names for Save (colours, pieces, panel shape) |
| `PLAN.md` | Design notes and iteration history |

## Status

The geometry is checked in code: closed solids, no break-through of sockets or
numbers, and tiles that fit the plate. Nothing has been verified on a printer yet:
print one tile and a few pieces first and tune **Fit clearance** for the click fit.
