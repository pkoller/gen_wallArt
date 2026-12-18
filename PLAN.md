# gen_wallArt — Parametric Wall Art Generator (browser)

Goal: a browser tool for designing a wall panel
made of many small 3D-printed pieces, then download a print kit: one 3MF file per
colour, a map of each plate, and a 1:1 assembly map. It is our own implementation:
no server, no account, everything runs client-side.

## Concept
- The panel is a **hex grid** (or square grid) of pieces inside a **shape**
  (rectangle, oval, hexagon or arch), with a chosen size in mm.
- Each **piece** is a thin hex/square base plate with a faceted **blade** on top
  (a tetrahedron: a base triangle plus an apex that rises and leans).
- Three **fields** drive every piece from its position on the panel:
  - **Height field** sets blade height: flat, rings, waves, ripple, radial ramp, noise, image.
  - **Direction field** sets lean direction: fixed, radial, swirl, flow (curl noise), converge, image gradient.
  - **Colour field** assigns a palette slot: height bands, rings, stripes, noise, random, direction, image.
- **No-touch guarantee**: the blade footprint and apex are clamped inside the
  piece's own cell, so neighbours never collide. The tool reports how many blades it shortened.
- Pieces are **numbered** (row-major across the panel).

## Output ("print kit", .zip)
- `plate_NN_<colour>.3mf`: pieces of one colour packed onto a 256×256 mm plate
  (configurable). Each object is named with its piece number. More plates are
  added automatically when one is full.
- `plate_NN_<colour>.svg`: a map showing which numbered piece sits where on that plate.
- `assembly_map.svg`: the whole panel at 1:1 scale (mm units), with numbers and colours.
- `project.json`: all settings, so the design can be loaded again.
- Stats before export: piece count, plates per colour, filament estimate (PLA, 1.24 g/cm³).

## Tech
- Plain HTML + ES modules, no build step. Three.js 0.160 (CDN, importmap) for
  the 3D preview with OrbitControls; JSZip 3.10.1 (CDN) for the kit.
- `src/noise.js`: seeded RNG + 2D simplex noise
- `src/fields.js`: height, direction and colour fields; image sampling
- `src/layout.js`: grid, shape masks, per-piece parameters, clamping
- `src/geometry.js`: piece mesh (vertices/triangles) shared by preview and export
- `src/export.js`: 3MF writer, plate packing, SVG maps, zip
- `src/main.js`: UI wiring, three.js scene, regeneration
- Served locally with `node serve.mjs` (tiny static server) at http://localhost:5173.

## Steps
1. Write the plan (this file).
2. Build the noise, fields, layout and geometry modules.
3. Build the UI and 3D preview.
4. Build the export (3MF, SVG maps, zip).
5. Run it in the browser pane, try every pattern, export a kit, and check the 3MF structure.

## Iteration 4: palettes, back numbers, modular wall tiles
- 12 curated palettes (ordered dark → light) plus Reverse / Shuffle.
- Solid modelling with manifold-3d 2.5.1 (WASM, CDN) in `src/csg.js`: each exported
  piece is one clean solid with its number recessed into the back (mirrored, readable
  from behind, top of the number = wall up) and the click socket cut in.
- `src/tiles.js`: the backing is split into tiles that fit the build plate. Each tile
  follows the outline of its grid cells, has 0/1/2/4 countersunk screw holes (hidden
  under the pieces), a barbed split pin + key pin under every piece, click-in
  tabs to its neighbours (`src/joints.js`), and its number on the back. Locking pins for the
  tabs print on their own plate; bow-tie keys only where a seam has no room for a tab.
- Click fit: pin r 2.4 mm, 3.2 mm tall, 0.35 mm barb; socket = pin + fit clearance
  (default 0.2 mm) with an undercut groove. Thin pieces get a small boss behind the socket.
- Not yet verified on a printer: print one tile + a few pieces first and tune "Fit clearance".
