// 1:1 cutting / drilling template for the wooden board, as one full-size SVG
// plus the same drawing split into A4 pages that overlap for taping together.
import { boardOutline, boardContent, BOARD_SHAPES, WOODS } from './board.js';
import { keyholeSVG } from './tiles.js';
import { lightSVG } from './lightframe.js';

const f2 = (x) => (Math.round(x * 100) / 100).toString();
const A4 = { w: 210, h: 297, m: 10, overlap: 10 };

// The drawing in board coordinates (x right, y down, origin = board centre).
function drawing(s, layout, tiles) {
  const outline = boardOutline(s, boardContent(s, layout, tiles));
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => -p[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const W = box.x1 - box.x0, H = box.y1 - box.y0;
  const P = (pt) => { const [x, y] = Array.isArray(pt) ? pt : [pt.x, pt.y]; return `${f2(x)},${f2(-y)}`; };
  const out = [];

  // faint 50 mm alignment crosses (they line up across the A4 pages)
  for (let x = Math.ceil(box.x0 / 50) * 50; x <= box.x1; x += 50) {
    for (let y = Math.ceil(box.y0 / 50) * 50; y <= box.y1; y += 50) {
      out.push(`<path d="M${x - 2},${y}h4M${x},${y - 2}v4" stroke="#bbb" stroke-width="0.2"/>`);
    }
  }
  // centre lines
  out.push(`<line x1="${f2(box.x0)}" y1="0" x2="${f2(box.x1)}" y2="0" stroke="#888" stroke-width="0.3" stroke-dasharray="6 2 1 2"/>`);
  out.push(`<line x1="0" y1="${f2(box.y0)}" x2="0" y2="${f2(box.y1)}" stroke="#888" stroke-width="0.3" stroke-dasharray="6 2 1 2"/>`);
  out.push(`<circle cx="0" cy="0" r="3" fill="none" stroke="#888" stroke-width="0.3"/>`);

  // cut line
  out.push(`<polygon points="${outline.map(P).join(' ')}" fill="none" stroke="#000" stroke-width="0.6"/>`);

  if (tiles) {
    // where each tile sits, and pilot holes for its screws
    tiles.plan.tiles.forEach((t, i) => {
      for (const loop of tiles.polygons[i] || []) out.push(`<polygon points="${loop.map(P).join(' ')}" fill="#1d3fbf" fill-opacity="0.05" stroke="#1d3fbf" stroke-width="0.4" stroke-dasharray="3 1.5"/>`);
      out.push(`<text x="${f2(t.cx)}" y="${f2(-t.cy + 4)}" font-size="12" text-anchor="middle" fill="#1d3fbf" fill-opacity="0.5" font-family="Arial, sans-serif" font-weight="bold">T${t.n}</text>`);
      for (const sc of t.screws) {
        const x = sc.x, y = -sc.y;
        out.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(s.screwDiameter)}" fill="none" stroke="#c62828" stroke-width="0.35"/>`);
        out.push(`<path d="M${f2(x - 6)},${f2(y)}h12M${f2(x)},${f2(y - 6)}v12" stroke="#c62828" stroke-width="0.25"/>`);
        out.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="0.6" fill="#c62828"/>`);
      }
      const kh = tiles.plan.keyhole;
      if (kh && kh.tile === t.n) out.push(keyholeSVG(kh, (x) => x, (y) => -y));
    });
    out.push(lightSVG(s, tiles.plan, (x) => x, (y) => -y));
  } else {
    // no tiles: where each numbered piece is glued
    for (const p of layout.pieces) {
      const fs = Math.max(4, (p.size || s.cell) * 0.22);
      const pts = p.cell.map(([x, y]) => [p.x + x, p.y + y]);
      out.push(`<polygon points="${pts.map(P).join(' ')}" fill="none" stroke="#999" stroke-width="0.3"/>`);
      out.push(`<text x="${f2(p.x)}" y="${f2(-p.y + fs * 0.35)}" font-size="${f2(fs)}" text-anchor="middle" fill="#666" font-family="Arial, sans-serif">${p.n}</text>`);
    }
  }

  // TOP marker above the art
  const artTop = Math.min(...boardContent(s, layout, tiles).map((p) => -(Array.isArray(p) ? p[1] : p.y)));
  const ty = (box.y0 + artTop) / 2;
  out.push(`<path d="M-6,${f2(ty + 4)}L0,${f2(ty - 4)}L6,${f2(ty + 4)}" fill="none" stroke="#000" stroke-width="0.6"/>`);
  out.push(`<text x="0" y="${f2(ty + 12)}" font-size="6" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold">TOP</text>`);

  // info block and 100 mm scale bar, inside the board near the bottom
  const by = box.y1 - Math.max(18, (box.y1 - Math.max(...boardContent(s, layout, tiles).map((p) => -(Array.isArray(p) ? p[1] : p.y)))) / 2 + 6);
  const shapeName = BOARD_SHAPES[s.boardShape] + (s.boardShape === 'polygon' ? ` (${s.boardSides} sides)` : '');
  out.push(`<text x="0" y="${f2(by)}" font-size="4" text-anchor="middle" font-family="Arial, sans-serif">Board template 1:1 · ${shapeName} · ${f2(W)} × ${f2(H)} mm · ${s.boardThickness} mm ${WOODS[s.wood]?.name || ''} · margin ${s.boardMargin} mm</text>`);
  out.push(`<g transform="translate(-50 ${f2(by + 4)})"><path d="M0,0h100M0,-2v4M50,-1.5v3M100,-2v4" stroke="#000" stroke-width="0.4"/><text x="50" y="6" font-size="3.5" text-anchor="middle" font-family="Arial, sans-serif">100 mm: measure this before cutting</text></g>`);

  return { body: out.join('\n'), box, W, H };
}

export function boardTemplate(s, layout, tiles) {
  const { body, box, W, H } = drawing(s, layout, tiles);
  const pad = 10;
  const full = `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(W + 2 * pad)}mm" height="${f2(H + 2 * pad)}mm" viewBox="${f2(box.x0 - pad)} ${f2(box.y0 - pad)} ${f2(W + 2 * pad)} ${f2(H + 2 * pad)}">
<rect x="${f2(box.x0 - pad)}" y="${f2(box.y0 - pad)}" width="${f2(W + 2 * pad)}" height="${f2(H + 2 * pad)}" fill="#fff"/>
${body}
</svg>`;

  // A4 portrait pages, each covering 190 x 277 mm of the drawing, overlapping by 10 mm
  const cw = A4.w - 2 * A4.m, ch = A4.h - 2 * A4.m;
  const sx = cw - A4.overlap, sy = ch - A4.overlap;
  const cols = Math.max(1, Math.ceil((W - A4.overlap) / sx));
  const rows = Math.max(1, Math.ceil((H - A4.overlap) / sy));
  const pages = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = box.x0 + c * sx, y0 = box.y0 + r * sy;
      const id = `page_r${r + 1}c${c + 1}`;
      pages.push({
        name: `board_template_pages/${id}.svg`,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${A4.w}mm" height="${A4.h}mm" viewBox="0 0 ${A4.w} ${A4.h}">
<defs><clipPath id="c"><rect x="${A4.m}" y="${A4.m}" width="${cw}" height="${ch}"/></clipPath></defs>
<rect width="${A4.w}" height="${A4.h}" fill="#fff"/>
<g clip-path="url(#c)"><g transform="translate(${f2(A4.m - x0)} ${f2(A4.m - y0)})">
${body}
</g></g>
<rect x="${A4.m}" y="${A4.m}" width="${cw}" height="${ch}" fill="none" stroke="#ccc" stroke-width="0.2"/>
<rect x="${A4.m + cw - A4.overlap}" y="${A4.m}" width="${A4.overlap}" height="${ch}" fill="#000" fill-opacity="0.04"/>
<rect x="${A4.m}" y="${A4.m + ch - A4.overlap}" width="${cw}" height="${A4.overlap}" fill="#000" fill-opacity="0.04"/>
<text x="${A4.w / 2}" y="${A4.h - 4}" font-size="3.5" text-anchor="middle" font-family="Arial, sans-serif">Row ${r + 1} of ${rows}, column ${c + 1} of ${cols} · print at 100% (no fit to page) · grey strips overlap the next page</text>
</svg>`,
      });
    }
  }
  return { full, pages, cols, rows, W, H };
}
