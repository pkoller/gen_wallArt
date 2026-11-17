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
| `PLAN.md` | Design notes and iteration history |

## Status

The geometry is checked in code: closed solids, no break-through of sockets or
numbers, and tiles that fit the plate. Nothing has been verified on a printer yet:
print one tile and a few pieces first and tune **Fit clearance** for the click fit.
