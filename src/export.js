// Plate packing, 3MF writer, SVG maps and the print-kit zip.
import { pieceMesh, pieceParts, meshVolume } from './geometry.js';
import { colourLabel } from './filaments.js';
import { shapeOutline, bladeFootprint, pieceBase } from './layout.js';
import { baseOutline, baseThickness } from './shapes.js';
import { pieceSolid } from './csg.js';
import { tileSolid, connectorSolid, bowtieOutline, keyholeSVG } from './tiles.js';
import { boardTemplate } from './template.js';

const MARGIN = 6;         // mm from the plate edge

// Group pieces by colour and pack them onto plates.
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
    if (!slots.length) throw new Error('Pieces are too large for the plate.');
    let k = 0, plateIdx = 0;
    while (k < list.length) {
      const items = [];
      for (let q = 0; q < slots.length && k < list.length; q++, k++) {
        items.push({ piece: list[k], x: slots[q][0], y: slots[q][1] });
      }
      plates.push({ color: c, hex: s.palette[c], index: ++plateIdx, items });
    }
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
export function estimate(s, layout, sections, holes = null) {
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
  const g = (v) => (v / 1000) * density;
  return {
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
  const fs = Math.max(4, s.cell * 0.22);
  const outline = shapeOutline(s).map(([x, y]) => `${f3(x + W / 2)},${f3(H / 2 - y)}`).join(' ');
  const parts = layout.pieces.map((p) => {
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
  const bt = bowtieOutline(s);
  for (const c of plan.connectors) {
    const cs = Math.cos(c.ang), sn = Math.sin(c.ang);
    out.push(`<polygon points="${bt.map(([x, y]) => P([c.x + x * cs - y * sn, c.y + x * sn + y * cs])).join(' ')}" fill="#1d3fbf" fill-opacity="0.25" stroke="#1d3fbf" stroke-width="0.5"/>`);
  }
  return out.join('\n');
}

export function plateSVG(s, plate, R) {
  const P = s.plateSize;
  const fs = Math.max(4, s.cell * 0.22);
  const parts = plate.items.map((it) => {
    const cx = it.x, cy = P - it.y;
    return `<polygon points="${polyPoints(pieceOutline(s, it.piece), cx, cy, -it.piece.theta)}" fill="${plate.hex}" stroke="#333" stroke-width="0.4"/>` +
      `<line x1="${f3(cx)}" y1="${f3(cy)}" x2="${f3(cx + Math.max(it.piece.L, it.piece.rho * 0.6))}" y2="${f3(cy)}" stroke="${textColor(plate.hex)}" stroke-opacity="0.5" stroke-width="0.8"/>` +
      `<text x="${f3(cx)}" y="${f3(cy + fs * 0.35)}" font-size="${f3(fs)}" text-anchor="middle" fill="${textColor(plate.hex)}" font-family="Arial, sans-serif">${it.piece.n}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${P}mm" height="${P}mm" viewBox="0 0 ${P} ${P}">
<rect width="${P}" height="${P}" fill="#fafafa" stroke="#000" stroke-width="0.6"/>
<text x="4" y="8" font-size="5" font-family="Arial, sans-serif">Plate ${plate.number} · colour ${plate.color + 1} ${colourLabel(plate.hex)} · ${plate.items.length} pieces</text>
${parts.join('\n')}
</svg>`;
}

const pause = () => new Promise((r) => setTimeout(r, 0));
const pad = (n) => String(n).padStart(2, '0');

// W: manifold wasm (null = plain meshes). tiles: { plan, sections, polygons } or null.
export async function buildKit(W, s, layout, tiles, onProgress = () => {}) {
  const plates = packPlates(s, layout);
  const zip = new JSZip();
  const solid = W && (s.backNumbers || s.clickMount);
  const notes = [];
  let plateNo = 0;
  for (let i = 0; i < plates.length; i++) {
    const pl = plates[i];
    const name = `plate_${pad(++plateNo)}_colour${pl.color + 1}_${pl.hex.slice(1)}`;
    onProgress(`Piece plate ${i + 1} of ${plates.length}`);
    await pause();
    const objects = pl.items.map((it) => {
      let mesh;
      try { mesh = solid ? pieceSolid(W, s, it.piece) : pieceMesh(s, it.piece, 0); }
      catch (e) { mesh = pieceMesh(s, it.piece, 0); notes.push(`Piece ${it.piece.n}: could not cut number/socket (${e.message || e})`); }
      return { name: 'Piece ' + String(it.piece.n).padStart(4, '0'), mesh, x: it.x, y: it.y };
    });
    zip.file(name + '.3mf', await make3MFBlob(model3MF(`Plate ${plateNo} (colour ${pl.color + 1})`, pl.hex, objects)));
    zip.file(name + '.svg', plateSVG(s, pl, layout.R));
  }

  const tileLines = [];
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
      if (w > s.plateSize - 2 * MARGIN + 0.01 || h > s.plateSize - 2 * MARGIN + 0.01) notes.push(`Tile ${t.n} is ${w.toFixed(0)} x ${h.toFixed(0)} mm and may not fit the plate.`);
      zip.file(`plate_${pad(++plateNo)}_tile${pad(t.n)}.3mf`, await make3MFBlob(model3MF(`Wall tile ${t.n}`, s.tileColor, [{ name: `Tile ${t.n}`, mesh, x: MARGIN - minX, y: MARGIN - minY }])));
      tileLines.push(`  tile ${t.n}: ${t.pieces.length} pieces, ${t.screws.length} screws, ${w.toFixed(0)} x ${h.toFixed(0)} mm`);
    }
    const overScrew = plan.tiles.flatMap((t) => t.screws.filter((sc) => sc.replacesPin).map((sc) => sc.piece));
    if (overScrew.length) notes.push(`Pieces ${overScrew.join(', ')} sit over a wall screw instead of a click pin: glue them on.`);
    if (plan.keyhole?.glued?.length) notes.push(`Piece${plan.keyhole.glued.length > 1 ? 's' : ''} ${plan.keyhole.glued.join(', ')} sit${plan.keyhole.glued.length > 1 ? '' : 's'} over the keyhole instead of a click pin: glue ${plan.keyhole.glued.length > 1 ? 'them' : 'it'} on.`);
    if (plan.connectors.length) {
      onProgress('Connectors');
      const key = connectorSolid(W, s);
      const xs = key.verts.map((v) => v[0]), ys = key.verts.map((v) => v[1]);
      const kw = Math.max(...xs) - Math.min(...xs) + 4, kh = Math.max(...ys) - Math.min(...ys) + 4;
      const cols = Math.max(1, Math.floor((s.plateSize - 2 * MARGIN) / kw));
      const rows = Math.max(1, Math.floor((s.plateSize - 2 * MARGIN) / kh));
      const total = plan.connectors.length + 2; // two spares
      for (let start = 0; start < total; start += cols * rows) {
        const objects = [];
        for (let k = start; k < Math.min(total, start + cols * rows); k++) {
          const q = k - start;
          objects.push({ name: `Connector ${k + 1}`, mesh: key, x: MARGIN + kw / 2 + (q % cols) * kw, y: MARGIN + kh / 2 + Math.floor(q / cols) * kh });
        }
        zip.file(`plate_${pad(++plateNo)}_connectors.3mf`, await make3MFBlob(model3MF('Connectors', s.tileColor, objects)));
      }
    }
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
  const est = estimate(s, layout, tiles ? tiles.sections : null, tiles ? tiles.holes : null);
  const lines = [
    'gen_wallArt print kit',
    `Panel: ${s.width} x ${s.height} mm, ${s.shape}, ${layout.pieces.length} pieces`,
    `Plates: ${plateNo}`,
    ...plates.map((p, i) => `  plate ${i + 1}: colour ${p.color + 1} (${colourLabel(p.hex)}), ${p.items.length} pieces`),
  ];
  if (tileLines.length) lines.push(`Wall tiles (colour ${colourLabel(s.tileColor)}):`, ...tileLines, `  connectors: ${tiles.plan.connectors.length} (+2 spares)`);
  const mat = (MATERIALS[s.material] || MATERIALS.pla).name;
  lines.push(`Filament estimate: ${est.grams.toFixed(0)} g ${mat} (${est.metres.toFixed(0)} m of 1.75 mm), at ${s.wallThickness} mm walls, ${s.topBottom} mm top/bottom, ${s.infill} % infill`,
    ...est.perColor.map((g, i) => g > 0 ? `  colour ${i + 1} (${colourLabel(s.palette[i])}): ${g.toFixed(0)} g` : '').filter(Boolean),
    ...(est.tileGrams > 0 ? [`  wall tiles (${colourLabel(s.tileColor)}): ${est.tileGrams.toFixed(0)} g (pins and connectors not included)`] : []),
    '  Match these settings in your slicer for the estimate to hold.', '', 'Printing',
    '- Open each .3mf in Bambu Studio, load the matching filament, slice and print.',
    '- The .svg next to each piece plate shows which numbered piece is where.');
  if (s.backNumbers) lines.push('- Every piece has its number recessed into its back, readable from behind; the top of the number points up the wall.');
  if (tileLines.length) {
    lines.push('', 'Mounting',
      '1. Lay the tiles out face down as on assembly_map.svg (T1 is top left; the tile number is on its back).',
      '2. Press a bow-tie connector into each pair of half pockets on the back where two tiles meet.',
      tiles?.plan?.keyhole
        ? `3. Either hang the panel on one nail: the green cross on the map (keyhole on the back of tile T${tiles.plan.keyhole.tile}, top centre); put the nail head through the round opening and let the panel drop onto it. Or, for a heavy panel, screw each tile to the wall through its countersunk holes (${s.screwDiameter} mm countersunk screws; red circles on the map).`
        : `3. Screw each tile to the wall through its countersunk holes (${s.screwDiameter} mm countersunk screws; red circles on the map).`,
      s.clickMount ? '4. Click each piece onto its pin. The small key pin only lets it go on one way round.' : '4. Glue each piece onto its place.');
  } else {
    lines.push('', 'assembly_map.svg is 1:1 scale: print it tiled or use it as a guide on the backing board.');
  }
  if (tpl) {
    lines.push('', 'Wooden board',
      `- board_template.svg is the board at 1:1 (${tpl.W.toFixed(0)} x ${tpl.H.toFixed(0)} mm, ${s.boardThickness} mm thick). The black line is the cut line.`,
      `- board_template_pages/ holds the same drawing on ${tpl.pages.length} A4 pages (${tpl.rows} rows x ${tpl.cols} columns). Print at 100 % (no "fit to page"), check the 100 mm scale bar, then tape the pages together: the grey strips overlap the next page and the small crosses line up.`,
      tileLines.length
        ? '- Tape the template to the board, drill pilot holes at the red crosses, then screw each tile (dashed blue outline) on through its countersunk holes.'
        : '- Tape the template to the board and glue each numbered piece onto its outline.',
      '- The centre lines and the TOP arrow mark the middle and the top of the board.');
  }
  if (notes.length) lines.push('', 'Notes', ...notes);
  zip.file('README.txt', lines.join('\r\n'));
  onProgress('Compressing');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
