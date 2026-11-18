# Wall Art Generator

A browser tool for designing 3D-printed parametric wall art. A panel is a grid of
small pieces (a base plate with a leaning, faceted blade on top). Patterns drive
each piece's height, lean direction and colour, and the tool exports a ready-to-print
kit: one 3MF per colour plate, wall tiles that hold the pieces, maps and templates.

Everything runs client-side. There is no server, account or build step.

## Features

- **Panel:** rectangle, oval, hexagon or arch; hex or square grid; 25–100 mm pieces.
- **Patterns:**
  - height: rings, waves, ripple, dome, ramp, noise, spiral, image
  - lean: fixed, radial, inward, swirl, flow, follow the surface, random
  - colour: by height, rings, stripes, noise, direction, random, image
- **Blade shapes:** snap to base (default), triangle, polygon, star, cone, or a custom
  shape drawn in the editor; tip cut for flat tops. Blades that would touch a
  neighbour are shortened automatically.
- **Base plates:** grid cell, circle, polygon, same as blade, or none.
- **Palettes:** 12 built-in palettes plus your own colours. Save your own presets;
  the four built-in presets are locked.
- **Print kit (.zip):**
  - one 3MF per colour plate (Bambu Studio), every piece numbered and
    with its number recessed into the back
  - modular wall tiles sized to the build plate, with countersunk screw holes,
    click pins (barbed split pin plus key pin) and bow-tie connectors between tiles
  - plate maps, a 1:1 assembly map, and a README with mounting steps
  - optional 1:1 wooden-board cutting template (full size and A4 pages)
- **Filament estimate** from wall thickness, top/bottom thickness, infill and material,
  per colour and for the tiles.
- **Preview extras:** wooden board (shape, thickness, margin, wood type) and a
  person for scale.

## Run locally

ES modules need to be served over HTTP (opening `index.html` as a file will not work):

```bash
node serve.mjs
```

Then open http://localhost:5173. Any static server works, e.g. `npx serve .`.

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
(jsDelivr), JSZip 3.10.1 (cdnjs). The page needs internet access for them.

## Usage statistics

**Visitors:** in the Cloudflare dashboard open the Pages project → Metrics →
Web Analytics and enable it. Cookieless, no code needed.

**Exports:** every Download print kit, Save, PNG and Assembly map click sends
the design settings to `functions/api/export.js` (a Pages Function), which
stores them in a D1 database. Stored per export: time, button, piece count,
the settings JSON (with `hasImage` instead of the image, and the file name for
Save) and a small JPEG of the art (about 6–30 KB; none when a photo relief is
used). No IP, user agent or cookie. Nothing is sent from `localhost`. Until a
database is bound, the endpoint answers 503 and the app carries on as normal.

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
tab, **JSON** downloads it, **Delete** removes the entry. It reads from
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

## Project layout

| Path | What it does |
| --- | --- |
| `index.html`, `style.css` | Page and styles |
| `src/main.js` | UI, 3D preview, presets, wiring |
| `src/layout.js` | Grid, panel shapes, per-piece parameters, no-touch check, defaults |
| `src/fields.js`, `src/noise.js` | Height / lean / colour patterns, seeded noise |
| `src/shapes.js`, `src/geometry.js` | Blade and base outlines, piece meshes |
| `src/csg.js` | Solid modelling (manifold-3d): back numbers, click sockets |
| `src/tiles.js` | Wall tiles, screw holes, pins, connectors |
| `src/export.js` | Plate packing, 3MF writer, maps, filament estimate, print kit |
| `src/board.js`, `src/template.js` | Wooden board preview and its cutting template |
| `src/human.js` | Scale figure |
| `serve.mjs` | Tiny local static server |
| `functions/api/export.js` | Cloudflare Pages Function: anonymous export counter (D1) |
| `functions/api/exports.js`, `server/` | Owner-only gallery data, Access token check, table setup |
| `gallery/` | Owner's gallery of exported designs |
| `src/filename.js` | Suggested file names for Save (colours, pieces, panel shape) |
| `PLAN.md` | Design notes and iteration history |

## Status

The geometry is checked in code: closed solids, no break-through of sockets or
numbers, and tiles that fit the plate. Nothing has been verified on a printer yet:
print one tile and a few pieces first and tune **Fit clearance** for the click fit.
