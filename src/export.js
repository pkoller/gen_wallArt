// Plate packing, 3MF writer, SVG maps and the print-kit zip.
import { pieceMesh, pieceParts, meshVolume } from './geometry.js';
import { colourLabel, filamentFor } from './filaments.js';
import { shapeOutline, bladeFootprint, pieceBase, ringPoint } from './layout.js';
import { baseOutline, baseThickness } from './shapes.js';
import { pieceSolid, mountPoint, numberPlacement } from './csg.js';
import { tileSolid, connectorSolid, bowtieOutline, keyholeSVG, pinLengths, lockingPin } from './tiles.js';
import { facesOut, frameColour, lightSegment, lightSVG, stripLength, frameVolume } from './lightframe.js';
import { boardTemplate } from './template.js';
import { triangulate, ccw } from './shapes.js';

const MARGIN = 6;         // mm from the plate edge

// What a piece covers on the plate (lean frame, as it is printed): the convex
// hull of its base and of the blade's loft, leaning tip included.
function plateHull(s, p) {
  const c = Math.cos(-p.theta), sn = Math.sin(-p.theta);
  const pts = pieceOutline(s, p).map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
  if (p.foot) for (let i = 0; i <= 10; i++) for (let k = 0; k < p.foot.length; k++) { const [x, y] = ringPoint(s, p, i / 10, k); pts.push([x, y]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...pts].reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// Big pieces: each turned to its smallest box (lying flat, any turn prints the
// same), then shelf by shelf, tallest first. rot: the turn (radians, around the
// piece origin) the plate applies. Returns lists of items, one per plate.
function shelfPack(s, list) {
  const sp = s.plateSpacing;
  const usable = s.plateSize - 2 * MARGIN;
  const boxes = list.map((p) => {
    const hull = plateHull(s, p);
    let best = null;
    for (let a = 0; a < 180; a += 3) {
      const r = (a * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
      const xs = hull.map(([x, y]) => x * c - y * sn), ys = hull.map(([x, y]) => x * sn + y * c);
      let b = { rot: r, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      b.w = b.x1 - b.x0; b.h = b.y1 - b.y0;
      if (b.w > usable || b.h > usable) continue;
      const score = b.w * b.h + 0.01 * b.h; // smallest box, then the flatter way round
      if (!best || score < best.score) { best = b; best.score = score; }
    }
    if (!best) throw new Error('Pieces are too large for the plate.');
    return { piece: p, ...best };
  });
  boxes.sort((a, b) => b.h - a.h || a.piece.n - b.piece.n);
  const plates = []; // { shelves: [{ y, h, x }], used, items }
  for (const b of boxes) {
    let placed = false;
    for (const pl of plates) {
      for (const sh of pl.shelves) if (b.h <= sh.h + 1e-6 && sh.x + b.w <= usable + 1e-6) { place(pl, sh, b); placed = true; break; }
      if (placed) break;
      if (pl.used + b.h <= usable + 1e-6) { const sh = { y: pl.used, h: b.h, x: 0 }; pl.shelves.push(sh); pl.used += b.h + sp; place(pl, sh, b); placed = true; break; }
    }
    if (!placed) { const pl = { shelves: [], used: 0, items: [] }; plates.push(pl); const sh = { y: 0, h: b.h, x: 0 }; pl.shelves.push(sh); pl.used = b.h + sp; place(pl, sh, b); }
  }
  function place(pl, sh, b) {
    // origin so the turned box sits at the shelf's next spot, filled from the back-left
    pl.items.push({ piece: b.piece, rot: b.rot, x: MARGIN + sh.x - b.x0, y: s.plateSize - MARGIN - sh.y - b.y1 });
    sh.x += b.w + sp;
  }
  return plates.map((pl) => pl.items.sort((a, b) => a.piece.n - b.piece.n));
}

// Group pieces by colour and pack them onto plates: small pieces in a staggered
// grid of slots (all pointing the same way), big ones by their real outline when
// that needs fewer plates.
export function packPlates(s, layout) {
  const plates = [];
  const R = layout.R;
  const sp = s.plateSpacing;
  const usable = s.plateSize - 2 * MARGIN;
  const n = Math.max(1, s.colorCount);
  for (let c = 0; c < n; c++) {
    const list = layout.pieces.filter((p) => p.color === c).sort((a, b) => a.n - b.n);
    if (!list.length) continue;
    const Lmax = Math.max(R, ...list.map((p) => p.extR));
    const Px = R + Lmax + sp;
    const Py = (2 * R + sp) * Math.sqrt(3) / 2;
    // slots: (centre x, centre y) with tip pointing to +x
    const slots = [];
    for (let row = 0; ; row++) {
      const y = MARGIN + R + row * Py;
      if (y + R > MARGIN + usable) break;
      const off = row & 1 ? Px / 2 : 0;
      for (let col = 0; ; col++) {
        const x = MARGIN + R + off + col * Px;
        if (x + Lmax > MARGIN + usable) break;
        slots.push([x, s.plateSize - y]); // fill from the back-left
      }
    }
    const bySlots = slots.length ? Math.ceil(list.length / slots.length) : Infinity;
    let groups = null;
    if (bySlots > 1) {
      const shelves = shelfPack(s, list);
      if (shelves.length < bySlots) groups = shelves;
    }
    if (!groups) {
      if (!slots.length) throw new Error('Pieces are too large for the plate.');
      groups = [];
      for (let k = 0; k < list.length; k += slots.length) {
        groups.push(list.slice(k, k + slots.length).map((p, q) => ({ piece: p, rot: 0, x: slots[q][0], y: slots[q][1] })));
      }
    }
    let plateIdx = 0;
    for (const items of groups) plates.push({ color: c, hex: s.palette[c], index: ++plateIdx, items });
  }
  plates.forEach((p, i) => { p.number = i + 1; });
  return plates;
}

export const MATERIALS = {
  pla: { name: 'PLA', density: 1.24 },
  petg: { name: 'PETG', density: 1.27 },
  abs: { name: 'ABS', density: 1.04 },
  asa: { name: 'ASA', density: 1.07 },
  tpu: { name: 'TPU', density: 1.21 },
};
const FILAMENT_AREA = Math.PI * 0.875 ** 2; // 1.75 mm filament, mm^2

// Printed volume of a part: an outer shell (walls on steep faces, top/bottom
// layers on flat faces) plus infill for the rest. `surfaces` = [area, |nz|] pairs.
function printedVolume(s, volume, surfaces) {
  let shell = 0;
  for (const [a, nz] of surfaces) shell += a * (nz * s.topBottom + (1 - nz) * s.wallThickness);
  shell = Math.min(volume, shell);
  return shell + (volume - shell) * (s.infill / 100);
}

function triSurfaces(mesh, skip = () => false) {
  const out = [];
  for (const [a, b, c] of mesh.tris) {
    const A = mesh.verts[a], B = mesh.verts[b], C = mesh.verts[c];
    if (skip(A, B, C)) continue;
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nzz);
    if (len > 1e-12) out.push([len / 2, Math.abs(nzz) / len]);
  }
  return out;
}

const polyArea = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a / 2); };

// Filament estimate. sections: tile CrossSections (or null when tiles are off).
// holes: lightweight windows per tile (CrossSection or null), optional
export function estimate(s, layout, sections, holes = null, plan = null) {
  const density = (MATERIALS[s.material] || MATERIALS.pla).density;
  const zb = baseThickness(s);
  const perColor = new Array(Math.max(1, s.colorCount)).fill(0);
  let solid = 0, printed = 0;
  for (const p of layout.pieces) {
    const parts = pieceParts(s, p);
    let vol = 0, surf = [];
    if (parts.length === 2) {
      // separate base plate + blade: the blade's lowest zb mm sit inside the plate
      const [base, blade] = parts;
      const footArea = polyArea(p.foot);
      vol = meshVolume(base) + meshVolume(blade) - footArea * zb;
      surf = [...triSurfaces(base), ...triSurfaces(blade, (A, B, C) => Math.max(A[2], B[2], C[2]) <= zb + 1e-6)];
      surf.push([-footArea, 1]); // the plate's top under the blade is covered
    } else {
      vol = meshVolume(parts[0]);
      surf = triSurfaces(parts[0]);
    }
    const pv = printedVolume(s, vol, surf);
    solid += vol; printed += pv;
    perColor[p.color] = (perColor[p.color] || 0) + pv;
  }
  let tilePrinted = 0;
  if (sections) {
    sections.forEach((cs, i) => {
      const win = holes ? holes[i] : null;
      const area = cs.area() - (win ? win.area() : 0), T = s.tileThickness;
      let perim = 0;
      for (const loop of [...cs.toPolygons(), ...(win ? win.toPolygons() : [])]) {
        const pts = loop.map((q) => (Array.isArray(q) ? q : [q.x, q.y]));
        for (let i = 0; i < pts.length; i++) perim += Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]);
      }
      const vol = area * T;
      solid += vol;
      tilePrinted += printedVolume(s, vol, [[area, 1], [area, 1], [perim * T, 0]]);
    });
    printed += tilePrinted;
  }
  // the light frame: thin walls, so nearly all of it is solid
  const framePrinted = plan?.light ? frameVolume(plan) : 0;
  solid += framePrinted; printed += framePrinted;
  const g = (v) => (v / 1000) * density;
  return {
    frameGrams: g(framePrinted),
    volume: printed,
    grams: g(printed),
    solidGrams: g(solid),
    metres: printed / FILAMENT_AREA / 1000,
    perColor: perColor.map(g),
    tileGrams: g(tilePrinted),
  };
}

const f3 = (x) => (Math.round(x * 1000) / 1000).toString();

// objects: [{ name, mesh: {verts, tris}, x, y }]
export function model3MF(title, hex, objects) {
  const color = hex.toUpperCase() + 'FF';
  const res = [], items = [];
  objects.forEach((o, k) => {
    const id = k + 2;
    const vs = o.mesh.verts.map((v) => `<vertex x="${f3(v[0])}" y="${f3(v[1])}" z="${f3(v[2])}"/>`).join('');
    const ts = o.mesh.tris.map((tr) => `<triangle v1="${tr[0]}" v2="${tr[1]}" v3="${tr[2]}"/>`).join('');
    res.push(`<object id="${id}" type="model" name="${o.name}" pid="1" pindex="0"><mesh><vertices>${vs}</vertices><triangles>${ts}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f3(o.x)} ${f3(o.y)} 0"/>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${title}</metadata>
<metadata name="Application">gen_wallArt</metadata>
<resources>
<basematerials id="1"><base name="${title}" displaycolor="#${color.slice(1)}"/></basematerials>
${res.join('\n')}
</resources>
<build>
${items.join('\n')}
</build>
</model>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

async function make3MFBlob(modelXml) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', RELS);
  zip.file('3D/3dmodel.model', modelXml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------- one Bambu Studio project per filament colour ----------
// src/bambu-a1.json: Bambu Studio's own project settings for the Bambu Lab A1
// 0.4 nozzle, 0.20mm Standard @BBL A1, Bambu PLA Basic @BBL A1 (system presets
// resolved with all their inherits/includes). Bambu Studio will not open a
// project without them; it switches to the user's printer if asked.
const BAMBU_BED = 256;
let bambuProfile = null;
async function loadBambuProfile() {
  if (!bambuProfile) bambuProfile = fetch(new URL('./bambu-a1.json', import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
  return bambuProfile;
}
const xmlEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// plates: [{ name, objects: [{ name, mesh, x, y }] }] -> 3MF bytes. Each kit plate
// becomes a plate of the project (laid out the way Bambu Studio lays out plates).
// Plain core 3MF with the colour as a material, so Windows 3D Builder opens it too.
async function bambuProject(title, hex, plates, profile) {
  const n = plates.length, root = Math.sqrt(n), cols = root > Math.round(root) ? Math.round(root) + 1 : Math.round(root);
  const stride = BAMBU_BED * 1.2;
  const color = hex.toUpperCase();
  const res = [], items = [], cfgObjects = [], cfgPlates = [];
  let id = 2, ident = 1000;
  plates.forEach((pl, pi) => {
    const ox = (pi % cols) * stride, oy = -Math.floor(pi / cols) * stride;
    const ids = [];
    for (const o of pl.objects) {
      const vs = o.mesh.verts.map((v) => `<vertex x="${f3(v[0])}" y="${f3(v[1])}" z="${f3(v[2])}"/>`).join('');
      const ts = o.mesh.tris.map((tr) => `<triangle v1="${tr[0]}" v2="${tr[1]}" v3="${tr[2]}"/>`).join('');
      res.push(`<object id="${id}" type="model" name="${xmlEsc(o.name)}" pid="1" pindex="0"><mesh><vertices>${vs}</vertices><triangles>${ts}</triangles></mesh></object>`);
      items.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f3(o.x + ox)} ${f3(o.y + oy)} 0" printable="1"/>`);
      cfgObjects.push(`  <object id="${id}">\n    <metadata key="name" value="${xmlEsc(o.name)}"/>\n    <metadata key="extruder" value="1"/>\n  </object>`);
      ids.push(id++);
    }
    cfgPlates.push(`  <plate>\n    <metadata key="plater_id" value="${pi + 1}"/>\n    <metadata key="plater_name" value="${xmlEsc(pl.name)}"/>\n    <metadata key="locked" value="false"/>\n`
      + ids.map((oid) => `    <model_instance>\n      <metadata key="object_id" value="${oid}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="${ident++}"/>\n    </model_instance>\n`).join('')
      + '  </plate>');
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
<metadata name="Application">BambuStudio-01.10.00.00</metadata>
<metadata name="BambuStudio:3mfVersion">1</metadata>
<metadata name="Title">${xmlEsc(title)}</metadata>
<resources>
<basematerials id="1"><base name="${xmlEsc(title)}" displaycolor="${color}FF"/></basematerials>
${res.join('\n')}
</resources>
<build>
${items.join('\n')}
</build>
</model>`;
  const config = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${cfgObjects.join('\n')}\n${cfgPlates.join('\n')}\n</config>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES.replace('</Types>', '<Default Extension="config" ContentType="text/xml"/>\n</Types>'));
  zip.file('_rels/.rels', RELS);
  zip.file('3D/3dmodel.model', model);
  zip.file('Metadata/model_settings.config', config);
  zip.file('Metadata/project_settings.config', JSON.stringify({ ...profile, filament_colour: [color] }, null, 4));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// "Dark Chocolate" -> "DarkChocolate"; unknown colours keep their hex
function colourFileName(hex) {
  const f = filamentFor(hex);
  return (f ? f.colour || f.short || f.name : hex.slice(1)).replace(/[^A-Za-z0-9]+/g, '') || hex.slice(1);
}

function textColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff';
}

// Outline of a piece's footprint in the panel frame (base plate, or blade if none)
function pieceOutline(s, p) {
  const b = pieceBase(s, p);
  if (b && s.base > 0) return b;
  const c = Math.cos(p.theta), sn = Math.sin(p.theta);
  return bladeFootprint(s, p).map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
}

// SVG points (y down) of an outline rotated by rot, centred on (cx, cy)
function polyPoints(pts, cx, cy, rot = 0) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  return pts.map(([x, y]) => `${f3(cx + x * c - y * sn)},${f3(cy - (x * sn + y * c))}`).join(' ');
}

// Whole panel at 1:1 scale, seen from the front. SVG y points down.
// tiles: { plan, polygons } with polygons = outline loops per tile (panel mm), optional
export function assemblySVG(s, layout, tiles = null) {
  const W = s.width, H = s.height;
  const outline = shapeOutline(s).map(([x, y]) => `${f3(x + W / 2)},${f3(H / 2 - y)}`).join(' ');
  const parts = layout.pieces.map((p) => {
    const fs = Math.max(4, (p.size || s.cell) * 0.22);
    const cx = p.x + W / 2, cy = H / 2 - p.y;
    const hex = s.palette[p.color];
    const ax = cx + Math.cos(p.theta) * p.rho * 0.75, ay = cy - Math.sin(p.theta) * p.rho * 0.75;
    return `<g><polygon points="${polyPoints(pieceOutline(s, p), cx, cy)}" fill="${hex}" stroke="#555" stroke-width="0.3"/>` +
      `<line x1="${f3(cx)}" y1="${f3(cy)}" x2="${f3(ax)}" y2="${f3(ay)}" stroke="${textColor(hex)}" stroke-opacity="0.45" stroke-width="${f3(fs * 0.12)}"/>` +
      `<text x="${f3(cx)}" y="${f3(cy + fs * 0.35)}" font-size="${f3(fs)}" text-anchor="middle" fill="${textColor(hex)}" font-family="Arial, sans-serif">${p.n}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fff"/>
<polygon points="${outline}" fill="#eee" stroke="#999" stroke-width="0.5"/>
${parts.join('\n')}
${tiles ? tilesSVG(s, tiles) : ''}
</svg>`;
}

// README, mounting step 2: how the tiles go together
function lightSteps(s, plan) {
  const L = plan.light, n = L.segments.length;
  return [
    n > 1 ? `1. Lay the ${n} parts (F1, F2, ... on the map) out on a table and press the dovetails of their feet into each other from above.` : '1. The frame is one part (F1 on the map).',
    [L.keyhole && 'Hang the frame on one nail (green cross on the map, keyhole in its foot)', L.screws.length && `${L.keyhole ? 'or, better,' : 'Screw it'} ${L.keyhole ? 'screw it ' : ''}to the wall through its foot (${s.screwDiameter} mm countersunk screws, red circles)`].filter(Boolean).join(', ').replace(/^/, '2. ') + '.',
    `3. Stick an LED strip up to 12 mm wide on the low rail inside the frame (dashed on the map), ${facesOut(s) ? 'on its outer side, shining onto the wall of the frame (the wall throws the light back in, soft and even)' : 'on its inner side, shining inwards'}: about ${(stripLength(plan) / 1000).toFixed(1)} m. The cable goes out through the opening at the bottom.`,
    '4. Low-voltage strips only (5 to 24 V), no more than about 5 W per metre, with a power supply that fits the strip. PLA goes soft at about 55 °C: let the light run for an hour and feel the wall before you leave it on. PETG takes more heat.',
    ...(filamentFor(frameColour(s))?.finish === 'translucent' ? ['   The frame is translucent: some light comes out at its sides, so the edge glows and lights the wall round the panel; a little less comes through the tiles.'] : []),
    (facesOut(s) ? '   If the middle stays too dark, stick a second strip on the inner side of the rail, shining inwards.\n' : '   If the tips of the panel stay too dark, stick a second strip on the outer side of the rail.\n')
      + '   White wall paint or white paper behind the frame makes the light brighter and more even.',
    ...(L.loose.length ? [`   Tiles ${L.loose.map((t) => 'T' + t).join(', ')} have no pin of their own: they hang on their neighbours by the tabs.`] : []),
  ];
}
function joinSteps(plan) {
  if (plan.tiles.length < 2) return ['2. (Only one tile: nothing to join.)'];
  const tabs = (plan.tabs || []).length, keys = plan.connectors.length, pins = pinLengths(plan);
  const key = 'press a bow-tie connector into each pair of half pockets on the back where two tiles meet';
  if (!tabs) return [keys ? `2. ${key[0].toUpperCase() + key.slice(1)}.` : '2. Put the tiles side by side (they have no connectors).'];
  return [
    `2. Join the tiles one after the other on a flat table: press each tab straight down into its opening until it clicks, then press along the whole seam until both tiles are level. When all are joined, push a locking pin into the slot of each of the ${tabs} tabs, thin edge first.`
      + (pins.length > 1 ? ` The pins come in ${pins.length} lengths (${pins.map((p) => `${p.count} x ${p.length} mm`).join(', ')}): take the longest one that goes into the slot.` : '')
      + (keys ? ` Seams with no room for a tab have pockets on the back instead: ${key.replace(' where two tiles meet', '')} there.` : ''),
    '   To take two tiles apart again, pull the locking pins out first.',
  ];
}

function tilesSVG(s, { plan, polygons }) {
  const W = s.width, H = s.height;
  const P = (pt) => { const [x, y] = Array.isArray(pt) ? pt : [pt.x, pt.y]; return `${f3(x + W / 2)},${f3(H / 2 - y)}`; };
  const out = [];
  plan.tiles.forEach((t, i) => {
    for (const loop of polygons[i] || []) out.push(`<polygon points="${loop.map(P).join(' ')}" fill="none" stroke="#1d3fbf" stroke-width="0.8" stroke-dasharray="4 2"/>`);
    for (const sc of t.screws) out.push(`<circle cx="${f3(sc.x + W / 2)}" cy="${f3(H / 2 - sc.y)}" r="${f3(s.screwDiameter)}" fill="none" stroke="#c62828" stroke-width="0.6"/><circle cx="${f3(sc.x + W / 2)}" cy="${f3(H / 2 - sc.y)}" r="0.8" fill="#c62828"/>`);
    const kh = plan.keyhole;
    if (kh && kh.tile === t.n) out.push(keyholeSVG(kh, (x) => x + W / 2, (y) => H / 2 - y));
    const fs = Math.max(8, s.cell * 0.5);
    out.push(`<text x="${f3(t.cx + W / 2)}" y="${f3(H / 2 - t.cy + fs * 0.35)}" font-size="${f3(fs)}" text-anchor="middle" fill="#1d3fbf" fill-opacity="0.35" font-family="Arial, sans-serif" font-weight="bold">T${t.n}</text>`);
  });
  for (const c of plan.connectors) {
    const bt = bowtieOutline(s, c.scale);
    const cs = Math.cos(c.ang), sn = Math.sin(c.ang);
    out.push(`<polygon points="${bt.map(([x, y]) => P([c.x + x * cs - y * sn, c.y + x * sn + y * cs])).join(' ')}" fill="#1d3fbf" fill-opacity="0.25" stroke="#1d3fbf" stroke-width="0.5"/>`);
  }
  out.push(lightSVG(s, plan, (x) => x + W / 2, (y) => H / 2 - y));
  return out.join('\n');
}

export function plateSVG(s, plate, R) {
  const P = s.plateSize;
  const parts = plate.items.map((it) => {
    const fs = Math.max(4, (it.piece.size || s.cell) * 0.22);
    const cx = it.x, cy = P - it.y;
    const rot = it.rot || 0, tip = Math.max(it.piece.L, it.piece.rho * 0.6);
    return `<polygon points="${polyPoints(pieceOutline(s, it.piece), cx, cy, -it.piece.theta + rot)}" fill="${plate.hex}" stroke="#333" stroke-width="0.4"/>` +
      `<line x1="${f3(cx)}" y1="${f3(cy)}" x2="${f3(cx + tip * Math.cos(rot))}" y2="${f3(cy - tip * Math.sin(rot))}" stroke="${textColor(plate.hex)}" stroke-opacity="0.5" stroke-width="0.8"/>` +
      `<text x="${f3(cx)}" y="${f3(cy + fs * 0.35)}" font-size="${f3(fs)}" text-anchor="middle" fill="${textColor(plate.hex)}" font-family="Arial, sans-serif">${it.piece.n}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${P}mm" height="${P}mm" viewBox="0 0 ${P} ${P}">
<rect width="${P}" height="${P}" fill="#fafafa" stroke="#000" stroke-width="0.6"/>
<text x="4" y="8" font-size="5" font-family="Arial, sans-serif">Build plate ${plate.number} · ${colourLabel(plate.hex)} · ${plate.items.length} pieces</text>
${parts.join('\n')}
</svg>`;
}

// ---------- wallart.3mf: the whole design assembled, as in the 3D viewer ----------
// Closed prism of a polygon (panel mm) from z0 to z1.
function prismMesh(poly, z0, z1) {
  const pts = ccw(poly), n = pts.length, verts = [], tris = [];
  for (const [x, y] of pts) verts.push([x, y, z0]);
  for (const [x, y] of pts) verts.push([x, y, z1]);
  for (const [a, b, c] of triangulate(pts)) { tris.push([a, c, b]); tris.push([n + a, n + b, n + c]); }
  for (let k = 0; k < n; k++) { const a = k, b = (k + 1) % n; tris.push([a, b, n + b]); tris.push([a, n + b, n + a]); }
  return { verts, tris };
}
// Copy of a mesh turned by rot around z and moved by (dx, dy, dz)
function placedMesh(m, rot, dx, dy, dz = 0) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  return { verts: m.verts.map(([x, y, z]) => [x * c - y * sn + dx, x * sn + y * c + dy, z + dz]), tris: m.tris };
}
// parts: [{ name, mesh, hex }] in the panel frame. One coloured object per part,
// all in place; lifted so the lowest point sits on z = 0.
function assembly3MF(title, parts) {
  const cols = [...new Set(parts.map((p) => p.hex.toUpperCase()))];
  let z0 = Infinity;
  for (const p of parts) for (const v of p.mesh.verts) z0 = Math.min(z0, v[2]);
  if (!isFinite(z0)) z0 = 0;
  const res = [], items = [];
  parts.forEach((p, k) => {
    const id = k + 2;
    const vs = p.mesh.verts.map((v) => `<vertex x="${f3(v[0])}" y="${f3(v[1])}" z="${f3(v[2] - z0)}"/>`).join('');
    const ts = p.mesh.tris.map((tr) => `<triangle v1="${tr[0]}" v2="${tr[1]}" v3="${tr[2]}"/>`).join('');
    res.push(`<object id="${id}" type="model" name="${xmlEsc(p.name)}" pid="1" pindex="${cols.indexOf(p.hex.toUpperCase())}"><mesh><vertices>${vs}</vertices><triangles>${ts}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}"/>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${xmlEsc(title)}</metadata>
<metadata name="Application">gen_wallArt</metadata>
<resources>
<basematerials id="1">${cols.map((c) => `<base name="${xmlEsc(colourLabel(c.toLowerCase()))}" displaycolor="${c}FF"/>`).join('')}</basematerials>
${res.join('\n')}
</resources>
<build>
${items.join('\n')}
</build>
</model>`;
}

const pause = () => new Promise((r) => setTimeout(r, 0));
const pad = (n) => String(n).padStart(2, '0');

// W: manifold wasm (null = plain meshes). tiles: { plan, sections, polygons } or null.
// renders: [{ name, blob }] pictures of the finished panel, added as they are.
// warnings: the design's open warnings as plain text (README lists them, or nothing).
export async function buildKit(W, s, layout, tiles, onProgress = () => {}, renders = [], warnings = []) {
  const plates = packPlates(s, layout);
  const zip = new JSZip();
  const solid = W && (s.backNumbers || s.clickMount);
  const notes = [];
  const assembled = []; // wallart.3mf: every part where it sits on the wall
  let plateNo = 0;
  // file-name part per filament ("IvoryWhite"); two different colours that
  // would get the same name keep their hex as well
  const colourNames = new Map(), usedNames = new Set();
  const colourName = (hex) => {
    const key = hex.toLowerCase();
    if (!colourNames.has(key)) {
      let n = colourFileName(key);
      if (usedNames.has(n)) n += '_' + key.slice(1);
      usedNames.add(n); colourNames.set(key, n);
    }
    return colourNames.get(key);
  };
  // the same plates again, grouped by filament colour (one Bambu project each)
  const byColour = new Map();
  const collect = (hex, plateName, objects, part) => {
    const key = hex.toLowerCase();
    if (!byColour.has(key)) byColour.set(key, { hex: key, plates: [], parts: new Set() });
    const g = byColour.get(key);
    g.plates.push({ name: plateName, objects });
    g.parts.add(part);
  };
  for (let i = 0; i < plates.length; i++) {
    const pl = plates[i];
    const name = `buildplate_${pad(++plateNo)}_${colourName(pl.hex)}`;
    onProgress(`Build plate ${i + 1} of ${plates.length}`);
    await pause();
    const objects = pl.items.map((it) => {
      let mesh;
      try { mesh = solid ? pieceSolid(W, s, it.piece) : pieceMesh(s, it.piece, 0); }
      catch (e) { mesh = pieceMesh(s, it.piece, 0); notes.push(`Piece ${it.piece.n}: could not cut number/socket (${e.message || e})`); }
      assembled.push({ name: 'Piece ' + String(it.piece.n).padStart(4, '0'), mesh: placedMesh(mesh, it.piece.theta, it.piece.x, it.piece.y), hex: pl.hex });
      if (it.rot) mesh = { verts: mesh.verts.map(([x, y, z]) => [x * Math.cos(it.rot) - y * Math.sin(it.rot), x * Math.sin(it.rot) + y * Math.cos(it.rot), z]), tris: mesh.tris };
      return { name: 'Piece ' + String(it.piece.n).padStart(4, '0'), mesh, x: it.x, y: it.y };
    });
    zip.file(name + '.3mf', await make3MFBlob(model3MF(`Build plate ${plateNo} (${colourLabel(pl.hex)})`, pl.hex, objects)));
    collect(pl.hex, name, objects, pl.color);
    zip.file(name + '.svg', plateSVG(s, pl, layout.R));
  }

  const piecePlates = plateNo;
  let tileCount = 0, connectorCount = 0, pinCount = 0;
  if (W && tiles) {
    const { plan, sections } = tiles;
    for (let i = 0; i < plan.tiles.length; i++) {
      const t = plan.tiles[i];
      onProgress(`Wall tile ${i + 1} of ${plan.tiles.length}`);
      await pause();
      const { mesh } = tileSolid(W, s, plan, t, sections[i]);
      const xs = mesh.verts.map((v) => v[0]), ys = mesh.verts.map((v) => v[1]);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
      if (w > s.plateSize - 2 * MARGIN + 0.01 || h > s.plateSize - 2 * MARGIN + 0.01) notes.push(`Tile ${t.n} is ${w.toFixed(0)} x ${h.toFixed(0)} mm and may not fit the build plate.`);
      const tileObjects = [{ name: `Tile ${t.n}`, mesh, x: MARGIN - minX, y: MARGIN - minY }];
      assembled.push({ name: `Tile ${t.n}`, mesh: placedMesh(mesh, 0, 0, 0, -s.tileThickness), hex: s.tileColor });
      const tileName = `buildplate_${pad(++plateNo)}_tile${pad(t.n)}_${colourName(s.tileColor)}`;
      zip.file(tileName + '.3mf', await make3MFBlob(model3MF(`Wall tile ${t.n}`, s.tileColor, tileObjects)));
      collect(s.tileColor, tileName, tileObjects, 'back');
      tileCount++;
    }
    const pins = pinLengths(plan);
    if (pins.length) {
      // the locking pins for the tabs, all on one build plate if they fit: a block
      // of rows per length, a few spares each (they are small)
      onProgress('Locking pins');
      let objects = [], y = MARGIN, n = 0;
      const flush = async () => {
        if (!objects.length) return;
        const name = `buildplate_${pad(++plateNo)}_locking_pins_${colourName(s.tileColor)}`;
        zip.file(name + '.3mf', await make3MFBlob(model3MF('Locking pins', s.tileColor, objects)));
        collect(s.tileColor, name, objects, 'back');
        objects = []; y = MARGIN;
      };
      for (const { length, count } of pins) {
        const mesh = lockingPin(W, s, length), stepX = length + 5, stepY = s.tileThickness + 5;
        const total = count + Math.max(2, Math.ceil(count / 10));
        const cols = Math.min(12, Math.floor((s.plateSize - 2 * MARGIN) / stepX));
        for (let k = 0; k < total; k++) {
          if (k % cols === 0) {
            if (k) y += stepY;
            if (y + stepY > s.plateSize - MARGIN) await flush();
          }
          objects.push({ name: `Locking pin ${++n} (${length} mm)`, mesh, x: MARGIN + stepX / 2 + (k % cols) * stepX, y: y + stepY / 2 });
        }
        y += stepY + 4;
        pinCount += total;
      }
      await flush();
    }
    if (plan.connectors.length) {
      onProgress('Connectors');
      // one set per key size (seams with little room get smaller keys), two spares each
      connectorCount = 0;
      for (const scale of [...new Set(plan.connectors.map((c) => c.scale || 1))].sort((a, b) => b - a)) {
        const key = connectorSolid(W, s, scale);
        const xs = key.verts.map((v) => v[0]), ys = key.verts.map((v) => v[1]);
        const kw = Math.max(...xs) - Math.min(...xs) + 4, kh = Math.max(...ys) - Math.min(...ys) + 4;
        const cols = Math.max(1, Math.floor((s.plateSize - 2 * MARGIN) / kw));
        const rows = Math.max(1, Math.floor((s.plateSize - 2 * MARGIN) / kh));
        const total = plan.connectors.filter((c) => (c.scale || 1) === scale).length + 2;
        const label = scale === 1 ? 'Connector' : `Small connector (${Math.round(scale * 100)} %)`;
        connectorCount += total;
        for (let start = 0; start < total; start += cols * rows) {
          const objects = [];
          for (let k = start; k < Math.min(total, start + cols * rows); k++) {
            const q = k - start;
            objects.push({ name: `${label} ${k + 1}`, mesh: key, x: MARGIN + kw / 2 + (q % cols) * kw, y: MARGIN + kh / 2 + Math.floor(q / cols) * kh });
          }
          const connName = `buildplate_${pad(++plateNo)}_connectors${scale === 1 ? '' : '_' + Math.round(scale * 100)}_${colourName(s.tileColor)}`;
          zip.file(connName + '.3mf', await make3MFBlob(model3MF(label + 's', s.tileColor, objects)));
          collect(s.tileColor, connName, objects, 'back');
        }
      }
    }
  }

  // the light frame behind the tiles: one segment per build plate
  const backPlates = plateNo, light = W && tiles ? tiles.plan.light : null;
  if (light) for (const seg of light.segments) {
    onProgress(`Light frame ${seg.n} of ${light.segments.length}`);
    await pause();
    const { mesh } = lightSegment(W, s, tiles.plan, seg);
    const xs = mesh.verts.map((v) => v[0]), ys = mesh.verts.map((v) => v[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    if (Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) > s.plateSize - 2 * MARGIN + 0.01) notes.push(`Light frame part F${seg.n} may not fit the build plate.`);
    const objects = [{ name: `Light frame F${seg.n}`, mesh, x: MARGIN - minX, y: MARGIN - minY }];
    assembled.push({ name: `Light frame F${seg.n}`, mesh: placedMesh(mesh, 0, 0, 0, -s.tileThickness - light.depth), hex: frameColour(s) });
    const name = `buildplate_${pad(++plateNo)}_light_frame${pad(seg.n)}_${colourName(frameColour(s))}`;
    zip.file(name + '.3mf', await make3MFBlob(model3MF(`Light frame F${seg.n}`, frameColour(s), objects)));
    collect(frameColour(s), name, objects, 'frame');
  }

  // combined/: one file per filament colour, every kit plate a plate of it
  const combined = [];
  if (byColour.size) {
    let profile = null;
    try { profile = await loadBambuProfile(); } catch (e) { notes.push(`The combined files could not be made (Bambu profile did not load: ${e.message || e}).`); }
    for (const g of profile ? byColour.values() : []) {
      const blades = [...g.parts].some((p) => p !== 'back');
      const back = g.parts.has('back');
      const file = colourName(g.hex) + (back && blades ? '_with_back_plate' : back ? '_back_plate' : '') + '.3mf';
      onProgress(`Combined file ${combined.length + 1} of ${byColour.size}`);
      await pause();
      zip.file('combined/' + file, await bambuProject(`gen_wallArt ${colourLabel(g.hex)}`, g.hex, g.plates, profile));
      combined.push({ file, plates: g.plates.length, hex: g.hex });
    }
  }

  // wallart.3mf: the design put together as in the 3D viewer (blades on their
  // tiles; the wooden board is left out)
  if (assembled.length) {
    onProgress('Assembled model');
    await pause();
    if (!tileCount && !s.board && s.mount) {
      assembled.push({ name: 'Backing', mesh: prismMesh(layout.cut || shapeOutline(s), -4, 0), hex: '#f4f2ee' });
    }
    zip.file('wallart.3mf', await make3MFBlob(assembly3MF('gen_wallArt', assembled)));
  }

  zip.file('assembly_map.svg', assemblySVG(s, layout, tiles));
  let tpl = null;
  if (s.board) {
    tpl = boardTemplate(s, layout, tiles);
    zip.file('board_template.svg', tpl.full);
    for (const pg of tpl.pages) zip.file(pg.name, pg.svg);
  }
  const { image, ...settings } = s;
  zip.file('project.json', JSON.stringify(settings, null, 2));
  for (const r of renders) zip.file(r.name, r.blob);
  const est = estimate(s, layout, tiles ? tiles.sections : null, tiles ? tiles.holes : null, tiles ? tiles.plan : null);
  const mat = (MATERIALS[s.material] || MATERIALS.pla).name;
  // one line per filament: the blade colours, then the back plate (tiles, locking pins, connectors)
  const range = (a, b) => (a === b ? `build plate ${a}` : `build plates ${a}-${b}`);
  const parts = [];
  for (let c = 0; c < Math.max(1, s.colorCount); c++) {
    const idx = plates.map((p, i) => (p.color === c ? i + 1 : 0)).filter(Boolean);
    if (!idx.length) continue;
    const n = plates.filter((p) => p.color === c).reduce((a, p) => a + p.items.length, 0);
    const g = est.perColor[c] || 0;
    parts.push(`  ${n} blades: ${colourLabel(s.palette[c])}, ${g.toFixed(0)} g, ${range(idx[0], idx.at(-1))}`);
  }
  if (tileCount) {
    const n = tileCount + pinCount + connectorCount;
    const what = [`${tileCount} tiles`, pinCount && `${pinCount} locking pins`, connectorCount && `${connectorCount} bow-tie connectors`].filter(Boolean).join(' + ');
    parts.push(`  ${n} back plate parts (${what}): ${colourLabel(s.tileColor)}, ${est.tileGrams.toFixed(0)} g, ${range(piecePlates + 1, backPlates)}`);
  }
  if (light) parts.push(`  ${light.segments.length} light frame parts: ${colourLabel(frameColour(s))}, ${est.frameGrams.toFixed(0)} g, ${range(backPlates + 1, plateNo)}`);
  // warnings first, right at the top of the README: pieces without a back number
  // (only when numbers are cut at all), then the open ones from the designer and
  // anything the export ran into; no section at all when there are none
  const unnumbered = solid && s.backNumbers ? layout.pieces.filter((p) => !numberPlacement(s, p)).map((p) => p.n) : [];
  const allWarnings = [
    ...(unnumbered.length ? [`${unnumbered.length} piece${unnumbered.length === 1 ? ' has' : 's have'} no room for a number on the back: ${unnumbered.join(', ')}. Find ${unnumbered.length === 1 ? 'it' : 'them'} by the build plate .svg.`] : []),
    ...warnings, ...notes,
  ];
  const lines = [
    'gen_wallArt print kit',
    `Printer build plate: ${s.plateSize} x ${s.plateSize} mm`,
    ...(allWarnings.length ? ['', 'WARNINGS', ...allWarnings.map((w) => '- ' + w), ''] : []),
    `Panel: ${s.width} x ${s.height} mm, ${s.shape}, ${layout.pieces.length} blades${tileCount ? `, ${tileCount} wall tiles` : ''}, ${plateNo} build plates`,
    '', 'Parts', ...parts,
    `  Filament: about ${est.grams.toFixed(0)} g ${mat} in all (${est.metres.toFixed(0)} m of 1.75 mm) at ${s.wallThickness} mm walls, ${s.topBottom} mm top/bottom, ${s.infill} % infill`,
  ];
  if (assembled.length) lines.push('', 'wallart.3mf is the whole design put together, as in the 3D viewer: every part in its place and colour. It is for looking at (or rendering), not for printing in one go.');
  lines.push('', 'Printing',
    '- Open each .3mf in Bambu Studio, load the matching filament, slice and print.',
    '- The .svg next to each blade build plate shows which numbered piece is where.');
  if (combined.length) {
    lines.push('- combined/ holds the same build plates with one file per filament colour (each kit build plate is a plate in it):',
      ...combined.map((c) => `    ${c.file}: ${c.plates} build plate${c.plates === 1 ? '' : 's'}, ${colourLabel(c.hex)}`),
      `  They are Bambu Studio projects for the Bambu Lab A1 0.4 nozzle (0.20mm Standard, PLA Basic${s.plateSize > BAMBU_BED ? `; your build plate is ${s.plateSize} mm, larger than its ${BAMBU_BED} mm bed` : ''}). For another printer pick it in Bambu Studio; set the filament to the one you use.`);
  }
  if (s.backNumbers && solid) lines.push(`- ${unnumbered.length ? 'Every piece but the ones listed under WARNINGS' : 'Every piece'} has its number recessed into its back, readable from behind; the top of the number points up the wall.`);
  if (tileCount) {
    // how the pieces go on: two pins from 50 mm up, one below; pieces without a
    // socket are glued, pieces without room for the key pin can go on turned round
    const mps = s.clickMount ? layout.pieces.map((p) => mountPoint(s, p)) : [];
    const glued = mps.filter((m) => !m.socket).length;
    const noKey = mps.filter((m) => m.socket && !m.key).length;
    const two = mps.some((m) => m.pins.length > 1), one = mps.some((m) => m.pins.length === 1);
    const pinWord = two && one ? 'its pin(s)' : two ? 'its two pins' : 'its pin';
    const kh = tiles.plan.keyhole;
    const where = kh && Math.abs(kh.offCentre) > 1.01 ? `${Math.abs(kh.offCentre).toFixed(0)} mm off centre` : 'top centre';
    const screws = tiles.plan.tiles.some((t) => t.screws.length);
    const screwText = `screw each tile to the wall through its countersunk holes (${s.screwDiameter} mm countersunk screws; red circles on the map)`;
    const steps = light ? lightSteps(s, tiles.plan) : [];
    if (light) lines.push('', 'Light frame', ...steps, '', 'Mounting the tiles on the light frame',
      '1. Lay the tiles out face down as on assembly_map.svg (T1 is top left; the tile number is on its back).',
      ...joinSteps(tiles.plan),
      `3. Hold the joined tiles in front of the frame so its ${light.pins.length} pins (orange circles on the map) stand in their holes, and press next to each pin until it clicks. Do this before the blades go on: they cover the holes.`);
    else lines.push('', 'Mounting',
      '1. Lay the tiles out face down as on assembly_map.svg (T1 is top left; the tile number is on its back).',
      ...joinSteps(tiles.plan),
      kh
        ? `3. Hang the panel on one nail: the green cross on the map (keyhole on the back of tile T${kh.tile}, ${where}); put the nail head through the round opening and let the panel drop onto it.${screws ? ` Or, for a heavy panel, ${screwText}.` : ''}`
        : screws ? `3. ${screwText[0].toUpperCase() + screwText.slice(1)}.` : '3. Fix the tiles to the wall or board (the design has no screw holes and no keyhole).');
    lines.push(s.clickMount
        ? `4. Click each piece onto ${pinWord}${s.backNumbers ? ' (the piece number is engraved on the tile next to it)' : ''}. The small key pin only lets it go on one way round.`
          + (noKey ? ` ${noKey} pieces have no room for a key pin: turn them by their number.` : '')
          + (glued ? ` ${glued} pieces are too small for a pin: glue them on.` : '')
        : `4. Glue each piece onto its place${s.backNumbers ? ' (the piece number is engraved on the tile)' : ''}.`);
  } else {
    lines.push('', 'assembly_map.svg is 1:1 scale: print it tiled or use it as a guide on the backing board.');
  }
  if (tpl) {
    lines.push('', 'Wooden board',
      `- board_template.svg is the board at 1:1 (${tpl.W.toFixed(0)} x ${tpl.H.toFixed(0)} mm, ${s.boardThickness} mm thick). The black line is the cut line.`,
      `- board_template_pages/ holds the same drawing on ${tpl.pages.length} A4 pages (${tpl.rows} rows x ${tpl.cols} columns). Print at 100 % (no "fit to page"), check the 100 mm scale bar, then tape the pages together: the grey strips overlap the next page and the small crosses line up.`,
      tileCount
        ? '- Tape the template to the board, drill pilot holes at the red crosses, then screw ' + (light ? 'the light frame (orange outline)' : 'each tile (dashed blue outline)') + ' on through its countersunk holes.'
        : '- Tape the template to the board and glue each numbered piece onto its outline.',
      '- The centre lines and the TOP arrow mark the middle and the top of the board.');
  }
  zip.file('README.txt', lines.join('\r\n'));
  onProgress('Compressing');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
