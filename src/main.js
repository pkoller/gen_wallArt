import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULTS, buildLayout, shapeOutline, OVERHANG_ERROR } from './layout.js';
import { HEIGHT_PATTERNS, DIRECTION_PATTERNS, COLOR_MODES, TWIST_PATTERNS, createImageSampler, imagePlacement } from './fields.js';
import { pieceMesh, rotateMesh } from './geometry.js';
import { makeSilhouette, setSilhouette, getSilhouette, silColours, silColourIndex, mainColours } from './silhouette.js';
import { packPlates, estimate, buildKit, assemblySVG, MATERIALS } from './export.js';
import { loadManifold, socketTooShallow, fromManifold, numberPlacement, pieceSolid } from './csg.js';
import { planTiles, tileSections, tileHoles, tileSolid } from './tiles.js';
import { lightDepth, lightOn, lightSegment, stripLength, frameColour, MIN_DEPTH } from './lightframe.js';
import { makeGlow, litFromBehind, wallShimmer, setLed } from './glow.js';
import { BOARD_SHAPES, WOODS, boardMesh, boardContent } from './board.js';
import { humanFigure } from './human.js';
import { FILAMENTS, BRANDS, BRAND_IDS, brandFilaments, setActiveBrands, snapPalette, filamentFor } from './filaments.js';
import { PRESETS, FAVOURITES } from './presets.js';
import { suggestFileName, cleanFileName } from './filename.js';
import { estimatePrice, formatPrice } from './pricing.js';
import { randomLook, randomBlock, RANDOM_BLOCKS, fitSockets } from './randomize.js';
import { GRIDS, SIZE_PATTERNS } from './tilings.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Curated palettes, ordered dark -> light so "By height" reads as depth.
const PALETTES = {
  'Spring': ['#2f5d3a', '#6fae5c', '#b9df8a', '#f4b6c8', '#fdf4e3', '#c9a7e8'],
  'Summer': ['#0e4c6d', '#1fa3b8', '#7fd3c6', '#ffd166', '#fff5d6', '#ef6f4f'],
  'Autumn': ['#3b1f14', '#7a2e17', '#b8531e', '#e08e2b', '#f1c27d', '#5e6b2f'],
  'Winter': ['#1c2b3a', '#3d5a73', '#7f9db5', '#c7d8e6', '#f5f8fb', '#8a1c2b'],
  'Ocean': ['#0b2545', '#13315c', '#2f6fae', '#8db7d6', '#e8f1f2', '#f4d35e'],
  'Sunset': ['#2b1b3d', '#7a2e4f', '#d1495b', '#ed7f4f', '#f6c06b', '#fbe7c6'],
  'Terracotta': ['#6b3e26', '#b5651d', '#d9a066', '#efd9b4', '#f7f1e6', '#3e5641'],
  'Forest': ['#1b3a2f', '#2d6a4f', '#52b788', '#b7e4c7', '#f1faee', '#8c5e3c'],
  'Nordic': ['#2e3440', '#4c566a', '#88a0b5', '#d8dee9', '#eceff4', '#bf616a'],
  'Desert': ['#3d2c2e', '#8e5b4a', '#c8875e', '#e3b98f', '#f3e3c8', '#7b8f6a'],
  'Monochrome': ['#111111', '#3a3a3a', '#707070', '#a8a8a8', '#dcdcdc', '#ffffff'],
  'Pastel': ['#a7c7e7', '#c1e7c4', '#fff1a8', '#fbd1a2', '#f7b2bd', '#d9c2f0'],
  'Neon pop': ['#1b1b1b', '#2f80ed', '#00c2a8', '#ffb400', '#ff3d7f', '#f5f5f5'],
  'Gold & ink': ['#14213d', '#1f3a5f', '#b08d57', '#e5c07b', '#f4ecd8', '#000000'],
  'Coral reef': ['#03494a', '#0f7173', '#f05d5e', '#f9a387', '#fde8d7', '#272932'],
};

// ---------- state ----------
let S = structuredClone(DEFAULTS);
let imageEl = null;      // HTMLImageElement
const usesImage = () => S.heightPattern === 'image' || S.colorMode === 'image';
let imageDataURL = null;
let shapeURL = null;     // the picture the panel takes its shape from (data URL)
// the panel's shape and colours come from a picture
const shapeSil = () => (S.shape === 'image' ? getSilhouette() : null);
const shapeColoured = () => !!shapeSil();
let layout = null;
let tiles = null;   // { plan, sections, polygons } when wall tiles are on
let Wasm = null;    // manifold-3d

// ---------- controls ----------
const opts = (o) => Object.entries(o);
// quick picks for the LED light: whites by colour temperature, then RGB strip colours
const LED_COLOURS = [['#ffc98a', 'Warm white (2700 K)'], ['#ffe2b8', 'Warm white (3000 K)'], ['#fff4e8', 'Neutral white (4000 K)'], ['#e8f0ff', 'Cool white (6500 K)'],
  ['#ff2a1a', 'Red'], ['#ff8a00', 'Orange'], ['#20ff40', 'Green'], ['#00c8ff', 'Ice blue'], ['#2040ff', 'Blue'], ['#c030ff', 'Purple'], ['#ff30a0', 'Pink']];
const CRAFTS = [['filament', '3D print filament'], ['wood', 'Wood']];
const isPrint = () => (S.craft || 'filament') === 'filament';
// full geometry goes with blades only or wall tiles only
const oneView = () => { if (S.showPieces && S.mount) S.fullDetail = false; };
const SECTIONS = [
  ['Material', [
    { k: 'craft', t: 'select', label: 'Made of', options: CRAFTS },
  ]],
  ['Panel', [
    { k: 'shape', t: 'select', label: 'Shape', options: [['rect', 'Rectangle'], ['oval', 'Oval'], ['hexagon', 'Hexagon'], ['arch', 'Arch'], ['image', 'Image silhouette']], then: () => keepAspect('width') },
    { k: 'shapeImage', t: 'shapefile', label: 'Shape image', show: () => S.shape === 'image',
      title: 'A picture with a transparent or plain background: its outline becomes the panel, its colours the blades' },
    { k: 'width', t: 'range', label: 'Width (mm)', min: 150, max: 2000, step: 10, then: () => keepAspect('width') },
    { k: 'height', t: 'range', label: 'Height (mm)', min: 150, max: 2000, step: 10, then: () => keepAspect('height') },
    { k: 'shapeFill', t: 'range', label: 'Edge pieces', min: 0.1, max: 0.95, step: 0.05, show: shapeColoured,
      title: 'How much of a piece must lie inside the silhouette to be kept: low = pieces reach past the outline, high = they stay inside it' },
    { k: 'grid', t: 'select', label: 'Grid', options: opts(GRIDS) },
    { k: 'cell', t: 'range', label: 'Piece size (mm)', min: 25, max: 100, step: 1 },
    { k: 'voronoiRegularity', t: 'range', label: 'Regularity', min: 0, max: 1, step: 0.05, show: () => S.grid === 'voronoi',
      title: '0 = wild, organic cells; 1 = calm, even cells, almost a honeycomb' },
    { k: 'sizeVar', t: 'range', label: 'Size variation', min: 0, max: 1, step: 0.01, show: () => S.grid === 'voronoi',
      title: 'Bigger and smaller pieces in one design: 0 = all about the piece size, 1 = from about a third to three times it (never under 18 mm)' },
    { k: 'sizePattern', t: 'select', label: 'Size pattern', options: opts(SIZE_PATTERNS), show: () => S.grid === 'voronoi' && S.sizeVar > 0 },
    { k: 'sizeFreq', t: 'range', label: 'Patch frequency', min: 0.3, max: 5, step: 0.05, show: () => S.grid === 'voronoi' && S.sizeVar > 0 && (S.sizePattern || 'noise') === 'noise' },
    { k: 'sizeAngle', t: 'range', label: 'Gradient angle (°)', min: 0, max: 360, step: 1, show: () => S.grid === 'voronoi' && S.sizeVar > 0 && S.sizePattern === 'ramp' },
    { k: 'sizeInvert', t: 'check', label: 'Swap big and small', show: () => S.grid === 'voronoi' && S.sizeVar > 0 },
    { k: 'voronoiSeed', t: 'range', label: 'Cell layout', min: 1, max: 999, step: 1, show: () => S.grid === 'voronoi',
      title: 'Another arrangement of the same kind of cells' },
    { k: 'edgeRefine', t: 'range', label: 'Finer pieces at the edge', min: 0, max: 2, step: 1, show: () => S.grid !== 'voronoi',
      title: 'Pieces cut by the outline give way to pieces half the size (2: then a quarter), so the shape is filled closer to its edge. Never under 18 mm. (Voronoi: Size pattern "Small along the outline")' },
    { k: 'gap', t: 'range', label: 'Gap (mm)', min: 0.5, max: 10, step: 0.5 },
    { k: 'edgeCut', t: 'range', label: 'Edge cut (mm)', min: 0, max: 100, step: 1, show: () => S.shape !== 'image' },
    { k: 'edgeBladesFree', t: 'check', label: 'Blades may grow past the cut', show: () => S.edgeCut > 0 },
    { k: 'frameSize', t: 'range', label: 'Frame size (mm)', min: 0, max: 100, step: 1,
      title: 'The wall tiles reach this far past the outer pieces all round, as a frame (also round the outline of a shape picture)' },
  ]],
  ['Base plate', [
    { k: 'base', t: 'range', label: 'Thickness (mm)', min: 0.6, max: 8, step: 0.2 },
    { k: 'baseSize', t: 'range', label: 'Size', min: 0.4, max: 1, step: 0.01 },
  ]],
  ['Blade shape', [
    { k: 'bladeSize', t: 'range', label: 'Footprint size', min: 0.3, max: 1, step: 0.01 },
    { k: 'tipCut', t: 'range', label: 'Tip cut', min: 0, max: 1, step: 0.01 },
    { k: 'tipCount', t: 'range', label: 'Tip count', min: 1, max: 6, step: 1 },
    { k: 'notchDepth', t: 'range', label: 'Notch depth', min: 0, max: 1, step: 0.01, show: () => S.tipCount > 1,
      title: 'How deep the V notches between the tips reach: 0 = none, 1 = down to the base plate' },
    { k: 'tipSpread', t: 'range', label: 'Tip spread', min: 0, max: 1.5, step: 0.01, show: () => S.tipCount > 1,
      title: 'How far out the points sit: 0 = all in the middle, 1 = over the middle of their part of the blade' },
    { k: 'tipRound', t: 'range', label: 'Tip roundness', min: 0, max: 1, step: 0.01,
      title: '0 = sharp points, 1 = blunt, dome-like tips' },
    { k: 'smoothTops', t: 'check', label: 'Smooth tops (even surface)', show: () => S.tipCut > 0.001 && !(S.tipCount > 1 && S.notchDepth > 0.001) },
    { k: 'concavity', t: 'range', label: 'Concavity', min: -1, max: 3, step: 0.05 },
  ]],
  ['Twist', [
    { k: 'twistAngle', t: 'range', label: 'Twist (°)', min: -360, max: 360, step: 1 },
    { k: 'twistPattern', t: 'select', label: 'Pattern', options: opts(TWIST_PATTERNS), show: () => S.twistAngle !== 0 },
    { k: 'twistFreq', t: 'range', label: 'Frequency', min: 0.2, max: 6, step: 0.05, show: () => S.twistAngle !== 0 && ['rings', 'noise'].includes(S.twistPattern) },
  ]],
  ['Surface', [
    { k: 'heightPattern', t: 'select', label: 'Pattern', options: opts(HEIGHT_PATTERNS) },
    { k: 'image', t: 'file', label: 'Image', show: () => usesImage() },
    { k: 'imageScale', t: 'range', label: 'Image zoom', min: 0.2, max: 5, step: 0.01, show: () => usesImage() && !!imageEl },
    { k: 'imageX', t: 'range', label: 'Image left / right', min: -1.5, max: 1.5, step: 0.01, show: () => usesImage() && !!imageEl },
    { k: 'imageY', t: 'range', label: 'Image down / up', min: -1.5, max: 1.5, step: 0.01, show: () => usesImage() && !!imageEl },
    { k: 'imageRotate', t: 'range', label: 'Image rotation (°)', min: -180, max: 180, step: 1, show: () => usesImage() && !!imageEl },
    { k: 'minHeight', t: 'range', label: 'Min height (mm)', min: 0, max: 80, step: 1 },
    { k: 'maxHeight', t: 'range', label: 'Max height (mm)', min: 1, max: 120, step: 1 },
    { k: 'heightFreq', t: 'range', label: 'Frequency', min: 0.1, max: 6, step: 0.05, show: () => ['rings', 'waves', 'ripple', 'noise', 'spiral'].includes(S.heightPattern) },
    { k: 'heightPhase', t: 'range', label: 'Phase', min: 0, max: 1, step: 0.01, show: () => ['rings', 'waves', 'ripple', 'spiral'].includes(S.heightPattern) },
    { k: 'spiralArms', t: 'range', label: 'Spiral arms', min: 1, max: 12, step: 1, show: () => S.heightPattern === 'spiral' },
    { k: 'heightAngle', t: 'range', label: 'Angle (°)', min: 0, max: 360, step: 1, show: () => ['waves', 'ramp'].includes(S.heightPattern) },
    { k: 'centerX', t: 'range', label: 'Centre X', min: -1, max: 1, step: 0.01, show: () => S.heightPattern !== 'image' },
    { k: 'centerY', t: 'range', label: 'Centre Y', min: -1, max: 1, step: 0.01, show: () => S.heightPattern !== 'image' },
    { k: 'heightInvert', t: 'check', label: 'Invert' },
  ]],
  ['Lean', [
    { k: 'dirPattern', t: 'select', label: 'Direction', options: opts(DIRECTION_PATTERNS) },
    { k: 'dirAngle', t: 'range', label: 'Angle (°)', min: 0, max: 360, step: 1 },
    { k: 'dirTwist', t: 'range', label: 'Twist', min: -6, max: 6, step: 0.05, show: () => S.dirPattern === 'swirl' },
    { k: 'dirFreq', t: 'range', label: 'Flow scale', min: 0.2, max: 4, step: 0.05, show: () => S.dirPattern === 'flow' },
    { k: 'dirCenterX', t: 'range', label: 'Centre X', min: -1, max: 1, step: 0.01, show: () => LEAN_CENTRED.includes(S.dirPattern) },
    { k: 'dirCenterY', t: 'range', label: 'Centre Y', min: -1, max: 1, step: 0.01, show: () => LEAN_CENTRED.includes(S.dirPattern) },
    { k: 'reach', t: 'range', label: 'Lean / reach', min: 0, max: 1.6, step: 0.01 },
    { k: 'bendy', t: 'check', label: 'Bendy (tip pulled, blade bends)', show: () => S.reach > 0 },
  ]],
  ['Colour', [
    { k: 'colorMode', t: 'select', label: 'Mode', options: opts(COLOR_MODES), show: () => !shapeColoured() },
    { k: 'brands', t: 'brands', label: 'Filament maker', show: isPrint },
    { k: 'colorCount', t: 'range', label: 'Colours', min: 1, max: 6, step: 1 },
    { k: 'palettes', t: 'palettes', label: 'Presets' },
    { k: 'palette', t: 'palette', label: 'Palette' },
    { k: 'filaments', t: 'filaments', label: 'Filament', show: isPrint },
    { k: 'tileColor', t: 'tilecolour', slot: 'tile', label: 'Wall tiles', show: () => S.mount },
    { k: 'frameColor', t: 'tilecolour', slot: 'frame', label: 'Light frame', show: () => lightOn(S) },
    { k: 'ledColor', t: 'color', label: 'LED light', show: () => lightOn(S), swatches: LED_COLOURS, view: () => { if (glow) { setLed(glow.led, S.ledColor); for (const m of frameMeshes) m.material.emissive?.copy(frameMaterial().emissive); } updateURL(); } },
    { k: 'colorFreq', t: 'range', label: 'Frequency', min: 0.2, max: 8, step: 0.1, show: () => !shapeColoured() && ['rings', 'stripes', 'noise'].includes(S.colorMode) },
    { k: 'colorAngle', t: 'range', label: 'Angle (°)', min: 0, max: 360, step: 1, show: () => !shapeColoured() && ['stripes', 'direction'].includes(S.colorMode) },
  ]],
  ['Randomness', [
    { k: 'seed', t: 'seed', label: 'Seed' },
  ]],
  // what the preview shows (never saved, shared or exported: the kit always has everything)
  ['View', [
    { k: 'showPieces', t: 'check', label: 'Show blades', then: oneView },
    { k: 'mount', t: 'check', label: 'Show wall tiles', then: oneView },
    // only for one of the two: with both shown it would be far too slow
    { k: 'fullDetail', t: 'check', label: 'Build complete geometry', show: () => S.showPieces !== S.mount,
      title: 'As in the print kit: wall tiles with their real click pins, blades with their sockets and back numbers. Slower; only when either the blades or the wall tiles are shown' },
  ]],
  ['Back & mounting', [
    { k: 'backNumbers', t: 'check', label: 'Number on back' },
    { k: 'numberDepth', t: 'range', label: 'Number depth (mm)', min: 0.2, max: 1.5, step: 0.05, show: () => S.backNumbers },
    { k: 'lightweight', t: 'check', label: 'Lightweight tiles', show: () => S.mount },
    { k: 'rimWidth', t: 'range', label: 'Window rim (mm)', min: 1.5, max: 10, step: 0.5, show: () => S.mount && S.lightweight },
    { k: 'spokeWidth', t: 'range', label: 'Spoke width (mm)', min: 1.5, max: 8, step: 0.5, show: () => S.mount && S.lightweight },
    { k: 'tileThickness', t: 'range', label: 'Tile thickness (mm)', min: 2.5, max: 8, step: 0.1, show: () => S.mount },
    { k: 'tileSize', t: 'range', label: 'Max tile size (mm)', min: 80, max: 400, step: 5, show: () => S.mount },
    { k: 'screws', t: 'select', label: 'Screw holes / tile', options: [[0, 'None'], [1, '1'], [2, '2'], [4, '4']], num: true, show: () => S.mount },
    { k: 'screwDiameter', t: 'select', label: 'Screw size', options: [[3, '3 mm'], [3.5, '3.5 mm'], [4, '4 mm'], [5, '5 mm']], num: true, show: () => S.mount && S.screws > 0 },
    { k: 'clickMount', t: 'check', label: 'Click pins', show: () => S.mount },
    { k: 'keyhole', t: 'check', label: 'Keyhole for a nail (top centre)', show: () => S.mount },
    { k: 'connectors', t: 'select', label: 'Click-in tabs between tiles', options: [[0, 'None'], [1, '1 per seam'], [2, '2 per seam'], [3, '3 per seam']], num: true, show: () => S.mount },
    { k: 'fitClearance', t: 'range', label: 'Fit clearance (mm)', min: 0, max: 0.5, step: 0.05, show: () => S.mount && S.clickMount },
  ]],
  ['LED backlight', [
    { k: 'lightFrame', t: 'check', label: 'Light frame behind the tiles', show: () => S.mount },
    { k: 'lightDepth', t: 'range', label: 'Frame depth (mm)', min: MIN_DEPTH, max: 60, step: 1, show: () => lightOn(S) },
    { k: 'lightOffset', t: 'range', label: 'Frame offset (mm)', min: -40, max: 40, step: 1, show: () => lightOn(S),
      title: 'Moves the frame\'s wall out (+, the wall tiles grow with it to cover it) or in (-, the outer blades then hang over the edge)' },
    { k: 'lightSmooth', t: 'range', label: 'Smooth the outline (mm)', min: 0, max: 80, step: 1, show: () => lightOn(S),
      title: 'Rounds the frame\'s outline instead of following the edge of the tiles exactly (it stays under the tiles)' },
    { k: 'ledFacing', t: 'select', label: 'LED strip faces', options: [['in', 'Inward (brighter)'], ['out', 'Outward, onto the wall (softer, even)']], show: () => lightOn(S) },
    { k: 'lightGlow', t: 'check', label: 'LEDs on (preview)', show: () => lightOn(S) },
    { k: 'roomLight', t: 'range', label: 'Room light (%, preview)', min: 0, max: 100, step: 1, show: () => lightOn(S), view: () => { syncBoardBtn(); updateURL(); } },
  ]],
  ['Scale figure (preview)', [
    { k: 'human', t: 'check', label: 'Show person' },
    { k: 'humanHeight', t: 'range', label: 'Person height (cm)', min: 100, max: 210, step: 1, show: () => S.human },
    { k: 'hangHeight', t: 'range', label: 'Art centre above floor (cm)', min: 50, max: 300, step: 1, show: () => S.human },
  ]],
  ['Wooden board (preview)', [
    { k: 'board', t: 'check', label: 'Show board' },
    { k: 'boardShape', t: 'select', label: 'Shape', options: opts(BOARD_SHAPES), show: () => S.board },
    { k: 'boardSides', t: 'range', label: 'Sides', min: 3, max: 12, step: 1, show: () => S.board && S.boardShape === 'polygon' },
    { k: 'boardThickness', t: 'range', label: 'Thickness (mm)', min: 6, max: 60, step: 1, show: () => S.board },
    { k: 'boardMargin', t: 'range', label: 'Margin (mm)', min: 0, max: 400, step: 5, show: () => S.board },
    { k: 'boardRotate', t: 'range', label: 'Rotation (°)', min: 0, max: 360, step: 1, show: () => S.board && S.boardShape !== 'circle' && S.boardShape !== 'panel' },
    { k: 'wood', t: 'select', label: 'Wood', options: Object.entries(WOODS).map(([k, w]) => [k, w.name]), show: () => S.board },
  ]],
  ['Printing', [
    { k: 'material', t: 'select', label: 'Filament type', options: Object.entries(MATERIALS).map(([k, v]) => [k, v.name]), show: isPrint },
    { k: 'wallThickness', t: 'range', label: 'Wall thickness (mm)', min: 0.4, max: 3, step: 0.05, show: isPrint },
    { k: 'topBottom', t: 'range', label: 'Top/bottom (mm)', min: 0.2, max: 3, step: 0.05, show: isPrint },
    { k: 'infill', t: 'range', label: 'Infill (%)', min: 0, max: 100, step: 1, show: isPrint },
    { k: 'plateSize', t: 'mm', label: 'Build plate (mm)', min: 100, max: 500, title: 'Usable bed size of your printer, e.g. 256 (X1 / P1 / A1), 180 (A1 mini), 320 (H2D)', show: isPrint },
    { k: 'plateSpacing', t: 'range', label: 'Spacing on plate (mm)', min: 1, max: 10, step: 0.5, show: isPrint },
  ]],
];

const panelEl = document.getElementById('controls');
const rows = [];

// ---------- presets: built-in (locked) + your own (saved in this browser) ----------
const USER_PRESETS_KEY = 'wallart-presets';
function loadUserPresets() {
  try { return JSON.parse(localStorage.getItem(USER_PRESETS_KEY) || '{}') || {}; } catch { return {}; }
}
function storeUserPresets(p) {
  try { localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(p)); return true; } catch { return false; }
}
// Lean patterns with a centre of their own
const LEAN_CENTRED = ['radial', 'converge', 'swirl', 'flow'];

// Settings that no longer exist (removed options): dropped when a design loads
const OBSOLETE = ['tipSnap', 'gravity', 'bladeShape', 'bladeSides', 'starInner', 'bladeRotate', 'bladeWidth', 'customShape', 'baseShape', 'baseSides', 'baseRotate'];
function withoutObsolete(o) {
  const out = { ...o };
  for (const k of OBSOLETE) delete out[k];
  // Show blades and Wall tiles are preview views: every design comes in with both on
  delete out.mount; delete out.showPieces; delete out.fullDetail;
  // what the export counter / print request adds to a design (gallery JSON)
  for (const k of ['hasImage', 'hasShapeImage', 'imageRef', 'shapeImageRef', 'fileName', 'priceEstimate']) delete out[k];
  // made before the lean had its own centre: radial, converge and swirl used the surface centre
  if (!('dirCenterX' in out) && ['radial', 'converge', 'swirl'].includes(out.dirPattern)) {
    out.dirCenterX = out.centerX || 0;
    out.dirCenterY = out.centerY || 0;
  }
  return out;
}

function applyPreset(values) {
  requestFit();
  const brands = S.brands || [];
  const { shapeImage, ...rest } = structuredClone(values);
  S = { ...structuredClone(DEFAULTS), ...withoutObsolete(rest) };
  // a preset with a picture as its shape (a saved design: keeps its palette)
  if (shapeImage) setShapeImage(shapeImage);
  if (!('brands' in values)) { S.brands = [...brands]; S.palette = fitBrands(S.palette); }
  fitTile();
  syncControls(); schedule();
}

let presetMsg = '';
function buildPresetBox() {
  const box = document.createElement('section');
  box.className = 'preset-box';
  box.innerHTML = `<h2>Presets</h2>
    <div class="presets favs"></div>
    <div class="presets builtin"></div>
    <div class="presets user"></div>
    <form class="preset-save">
      <input type="text" placeholder="Name for your preset" maxlength="40" />
      <button type="submit">Save preset</button>
    </form>
    <div class="preset-msg"></div>`;
  const favs = box.querySelector('.favs');
  for (const [name, file] of Object.entries(FAVOURITES)) {
    if (!PRESETS[name]) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fav';
    b.title = 'Built-in preset (cannot be overwritten)';
    const img = document.createElement('img');
    img.src = `presets/thumbs/${file}.jpg`; img.alt = ''; img.loading = 'lazy';
    const label = document.createElement('span');
    label.textContent = name;
    b.append(img, label);
    b.onclick = () => applyPreset(PRESETS[name]);
    favs.appendChild(b);
  }
  const builtin = box.querySelector('.builtin');
  for (const name of Object.keys(PRESETS)) {
    if (name in FAVOURITES) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.title = 'Built-in preset (cannot be overwritten)';
    b.onclick = () => applyPreset(PRESETS[name]);
    builtin.appendChild(b);
  }
  const user = box.querySelector('.user');
  const mine = loadUserPresets();
  for (const name of Object.keys(mine).sort((a, b) => a.localeCompare(b))) {
    const wrap = document.createElement('span');
    wrap.className = 'user-preset';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.title = 'Your preset: click to load. Save with the same name to overwrite.';
    b.onclick = () => { applyPreset(mine[name]); box.querySelector('input').value = name; };
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'del';
    del.textContent = '×';
    del.title = `Delete "${name}"`;
    del.onclick = () => {
      if (!confirm(`Delete your preset "${name}"?`)) return;
      const all = loadUserPresets();
      delete all[name];
      storeUserPresets(all);
      presetMsg = `Deleted "${name}".`;
      refreshPresetBox();
    };
    wrap.append(b, del);
    user.appendChild(wrap);
  }
  const msgEl = box.querySelector('.preset-msg');
  msgEl.textContent = presetMsg;
  presetMsg = '';
  box.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const name = box.querySelector('input').value.trim();
    const isBuiltin = Object.keys(PRESETS).some((n) => n.toLowerCase() === name.toLowerCase());
    if (!name) { msgEl.textContent = 'Give the preset a name first.'; msgEl.className = 'preset-msg warn'; return; }
    if (isBuiltin) { msgEl.textContent = `"${name}" is a built-in preset and can't be overwritten. Pick another name.`; msgEl.className = 'preset-msg warn'; return; }
    const all = loadUserPresets();
    const existed = name in all;
    all[name] = structuredClone(S);
    if (!storeUserPresets(all)) { msgEl.textContent = 'Could not save: browser storage is unavailable.'; msgEl.className = 'preset-msg warn'; return; }
    presetMsg = existed ? `Updated "${name}".` : `Saved "${name}".`;
    refreshPresetBox();
  };
  return box;
}
function refreshPresetBox() {
  const fresh = buildPresetBox();
  const old = panelEl.querySelector('.preset-box');
  if (old) old.replaceWith(fresh);
}

function buildControls() {
  panelEl.innerHTML = '';
  rows.length = 0;
  panelEl.appendChild(buildPresetBox());

  for (const [title, ctrls] of SECTIONS) {
    const sec = document.createElement('section');
    sec.innerHTML = `<h2>${title}</h2>`;
    if (RANDOM_BLOCKS[title]) {
      const dice = document.createElement('button');
      dice.type = 'button';
      dice.className = 'dice-mini';
      dice.textContent = '🎲';
      dice.title = `Randomize ${title.replace(/ (preview)$/, '').toLowerCase()}`;
      dice.setAttribute('aria-label', dice.title);
      dice.onclick = () => randomizeBlock(title);
      sec.querySelector('h2').appendChild(dice);
    }
    for (const c of ctrls) {
      const row = document.createElement(['range', 'seed', 'palette', 'palettes', 'filaments', 'brands', 'tilecolour'].includes(c.t) ? 'div' : 'label');
      row.className = 'row';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = c.label;
      row.appendChild(name);
      let input, out;
      if (c.t === 'select') {
        input = document.createElement('select');
        for (const [v, l] of c.options) { const o = document.createElement('option'); o.value = v; o.textContent = l; input.appendChild(o); }
        input.onchange = () => {
          S[c.k] = c.num ? Number(input.value) : input.value;
          // back to filament: colours move onto the picked makers again, pickers lock
          if (c.k === 'craft') {
            // wood: one light wood tone (like maple or birch)
            if (S.craft === 'wood') { S.colorCount = 1; S.palette[0] = '#e3c69c'; }
            S.palette = fitBrands(S.palette); fitTile(); syncControls();
          }
          if (c.then) { c.then(); syncControls(); }
          refreshVisibility(); schedule();
        };
      } else if (c.t === 'range') {
        input = document.createElement('input');
        Object.assign(input, { type: 'range', min: c.min, max: c.max, step: c.step });
        out = document.createElement('input');
        Object.assign(out, { type: 'number', step: 'any', className: 'num' });
        input.oninput = () => { S[c.k] = Number(input.value); out.value = input.value; if (c.view) return c.view(); if (c.then) { c.then(); syncControls(); } refreshVisibility(); schedule(); };
        // typed numbers may go past the slider's range (only kept above zero where needed)
        out.oninput = () => {
          const v = parseFloat(out.value.replace(',', '.'));
          if (!Number.isFinite(v)) return;
          S[c.k] = c.step >= 1 && Number.isInteger(c.step) && ['colorCount', 'spiralArms'].includes(c.k) ? Math.round(v) : v;
          input.value = v;
          if (c.view) return c.view();
          if (c.then) { c.then(); for (const r of rows) if (r.c.t === 'range' && r.c !== c) { r.input.value = S[r.c.k]; r.out.value = S[r.c.k]; } }
          refreshVisibility(); schedule();
        };
        out.onchange = () => { out.value = S[c.k]; };
      } else if (c.t === 'mm') {
        // a size typed in mm; only values in range count, the field shows the kept one on leaving it
        input = document.createElement('input');
        Object.assign(input, { type: 'number', min: c.min, max: c.max, step: 1, className: 'num', inputMode: 'numeric' });
        if (c.title) input.title = c.title;
        const read = () => parseFloat(String(input.value).replace(',', '.'));
        input.oninput = () => {
          const v = read();
          if (!Number.isFinite(v) || v < c.min || v > c.max) return;
          S[c.k] = v; refreshVisibility(); schedule();
        };
        input.onchange = () => {
          const v = read();
          if (Number.isFinite(v)) { S[c.k] = Math.min(c.max, Math.max(c.min, v)); schedule(); }
          input.value = S[c.k];
        };
      } else if (c.t === 'check') {
        input = document.createElement('input');
        input.type = 'checkbox';
        if (c.title) input.title = c.title;
        input.onchange = () => {
          S[c.k] = input.checked;
          if (c.then) { c.then(); syncControls(); } // a toggle that switches another one
          refreshVisibility(); schedule(); // the camera stays where it is
        };
      } else if (c.t === 'palette') {
        input = document.createElement('div');
        input.className = 'palette';
        for (let i = 0; i < 6; i++) {
          const ci = document.createElement('input');
          ci.type = 'color';
          ci.oninput = () => { S.palette[i] = ci.value; syncFilaments(); schedule(); };
          input.appendChild(ci);
        }
      } else if (c.t === 'filaments') {
        // one drop-down per colour: pick a filament you own, or keep a custom colour
        input = document.createElement('div');
        input.className = 'filaments';
        for (let i = 0; i < 6; i++) input.appendChild(filamentPicker(i));
      } else if (c.t === 'brands') {
        // one maker, or several (Mix: tick the makers to combine)
        input = document.createElement('div');
        input.className = 'brands';
        const sel = document.createElement('select');
        sel.innerHTML = '<option value="">RGB (any colour)</option>' +
          BRAND_IDS.map((id) => `<option value="${id}">${BRANDS[id].name}</option>`).join('') +
          '<option value="mix">Mix makers…</option>';
        const ticks = document.createElement('div');
        ticks.className = 'brand-ticks';
        ticks.innerHTML = BRAND_IDS.map((id) => `<label><input type="checkbox" value="${id}" /> ${BRANDS[id].name}</label>`).join('');
        sel.onchange = () => {
          brandMix = sel.value === 'mix';
          if (brandMix) { ticks.hidden = false; if (!S.brands.length) setBrands([BRAND_IDS[0]]); else syncControls(); }
          else setBrands(sel.value ? [sel.value] : []);
        };
        ticks.onchange = () => {
          const ids = [...ticks.querySelectorAll('input:checked')].map((x) => x.value);
          setBrands(ids);
        };
        input.append(sel, ticks);
      } else if (c.t === 'seed') {
        input = document.createElement('div');
        input.className = 'seed';
        const n = document.createElement('input');
        n.type = 'number'; n.min = 0; n.max = 99999;
        n.oninput = () => { S.seed = Number(n.value) | 0; schedule(); };
        const b = document.createElement('button');
        b.textContent = 'Shuffle';
        b.type = 'button';
        b.onclick = (e) => { e.preventDefault(); S.seed = Math.floor(Math.random() * 99999); n.value = S.seed; schedule(); };
        input.append(n, b);
      } else if (c.t === 'palettes') {
        input = document.createElement('div');
        input.className = 'palettes';
        for (const [name, cols] of Object.entries(PALETTES)) {
          const b = document.createElement('button');
          b.type = 'button';
          b.title = name;
          b.innerHTML = cols.map((h) => `<i style="background:${h}"></i>`).join('') + `<span>${name}</span>`;
          b.onclick = () => { S.palette = fitBrands([...cols]); syncControls(); schedule(); };
          input.appendChild(b);
        }
        const tools = document.createElement('div');
        tools.className = 'palette-tools';
        tools.innerHTML = '<button type="button" data-a="rev">Reverse</button><button type="button" data-a="shuf">Shuffle</button>';
        tools.onclick = (e) => {
          const a = e.target.dataset.a; if (!a) return;
          const n = S.colorCount, used = S.palette.slice(0, n);
          if (a === 'rev') used.reverse();
          else for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [used[i], used[j]] = [used[j], used[i]]; }
          S.palette = [...used, ...S.palette.slice(n)];
          syncControls(); schedule();
        };
        input.appendChild(tools);
        row.classList.add('wide');
      } else if (c.t === 'tilecolour') {
        // the wall tiles' own colour: a colour field and a filament drop-down
        input = document.createElement('div');
        input.className = 'tilecolour';
        input.dataset.slot = c.slot;
        const ci = document.createElement('input');
        ci.type = 'color';
        ci.oninput = () => { S[c.k] = ci.value; syncFilaments(); schedule(); };
        input.append(ci, filamentPicker(c.slot));
      } else if (c.t === 'color') {
        input = document.createElement('input');
        input.type = 'color';
        input.className = 'single-color';
        input.oninput = () => { S[c.k] = input.value; if (c.view) c.view(); else schedule(); };
        if (c.swatches) {
          const pick = input, box = document.createElement('span');
          box.className = 'led-swatches';
          box.appendChild(pick);
          for (const [hex, name] of c.swatches) {
            const b = document.createElement('button');
            Object.assign(b, { type: 'button', title: name, className: 'led-swatch' });
            b.setAttribute('aria-label', name);
            b.style.background = hex;
            b.onclick = () => { pick.value = hex; pick.oninput(); };
            box.appendChild(b);
          }
          input = box;
          input.value = pick.value; // syncControls sets the picker through this
          Object.defineProperty(input, 'value', { get: () => pick.value, set: (v) => { pick.value = v; } });
        }
      } else if (c.t === 'file') {
        // the file picker, and a button that gives the panel the picture's proportions
        input = document.createElement('span');
        input.className = 'image-pick';
        const file = document.createElement('input');
        file.type = 'file';
        file.accept = 'image/*';
        file.onchange = () => { if (file.files[0]) loadImageFile(file.files[0]); };
        const fit = document.createElement('button');
        fit.type = 'button';
        fit.textContent = 'Fit panel to image';
        fit.title = 'Give the panel the proportions of the picture (the width stays where it can), so the whole picture is on it';
        fit.onclick = fitPanelToImage;
        input.append(file, fit);
      } else if (c.t === 'shapefile') {
        input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = () => {
          const f = input.files[0];
          if (!f) return;
          const fr = new FileReader();
          fr.onload = () => setShapeImage(fr.result, !missingPictures.delete('shapeImage'));
          fr.readAsDataURL(f);
        };
      }
      row.appendChild(input);
      if (out) row.appendChild(out);
      sec.appendChild(row);
      rows.push({ c, row, input, out });
    }
    panelEl.appendChild(sec);
  }
  syncControls();
}

function syncControls() {
  if (!Array.isArray(S.brands)) S.brands = [];
  setActiveBrands(S.brands);
  for (const { c, input, out } of rows) {
    if (c.t === 'select') input.value = String(S[c.k]);
    else if (c.t === 'mm') input.value = S[c.k];
    else if (c.t === 'range') { input.value = S[c.k]; out.value = S[c.k]; }
    else if (c.t === 'check') input.checked = !!S[c.k];
    else if (c.t === 'file') input.querySelector('button').disabled = !imageEl;
    else if (c.t === 'color') input.value = S[c.k];
    else if (c.t === 'palette') [...input.children].forEach((ci, i) => {
      // with a filament maker picked, colours come from the filament drop-downs only
      ci.value = S.palette[i];
      ci.disabled = isPrint() && S.brands.length > 0;
      ci.title = ci.disabled ? 'Pick the filament below (or set Filament maker to RGB for any colour)' : '';
    });
    else if (c.t === 'filaments') syncFilaments();
    else if (c.t === 'tilecolour') {
      const ci = input.querySelector('input[type=color]');
      ci.value = S[c.k];
      ci.disabled = isPrint() && S.brands.length > 0;
      ci.title = ci.disabled ? 'Pick the filament next to it (or set Filament maker to RGB for any colour)' : c.label + ' colour';
      input.querySelector('.fpick').hidden = !isPrint();
    }
    else if (c.t === 'brands') {
      const [sel, ticks] = input.children;
      if (S.brands.length > 1) brandMix = true;
      sel.value = brandMix ? 'mix' : (S.brands[0] || '');
      ticks.hidden = !brandMix;
      ticks.querySelectorAll('input').forEach((x) => { x.checked = S.brands.includes(x.value); });
    }
    else if (c.t === 'seed') input.querySelector('input').value = S.seed;
  }
  refreshVisibility();
}

function refreshVisibility() {
  for (const { c, row, input } of rows) {
    row.hidden = c.show ? !c.show() : false;
    if (c.t === 'palette' || c.t === 'filaments') [...input.children].forEach((ci, i) => { ci.hidden = i >= S.colorCount; });
  }
  // a block with nothing to show (e.g. Printing for wood) hides as a whole
  for (const sec of panelEl.querySelectorAll('section')) {
    const r = sec.querySelectorAll(':scope > .row');
    if (r.length) sec.hidden = [...r].every((x) => x.hidden);
  }
}

// a design opened from the gallery without its picture(s): the next picture
// picked for each is taken as the design's own (size, palette and placement kept)
let openPictures = null;
let missingPictures = new Set();
function loadImageFile(file) {
  const fr = new FileReader();
  fr.onload = () => setImage(fr.result, !missingPictures.delete('image'));
  fr.readAsDataURL(file);
}
// takeColours: a newly loaded picture also sets the palette (its main colours,
// dark -> light; moved onto the picked filament makers). Not when a saved
// design brings its picture along: its palette is already chosen.
function setImage(url, takeColours = false) {
  return new Promise((done) => {
  const img = new Image();
  img.onerror = () => done();
  img.onload = () => {
    imageEl = img; imageDataURL = url;
    if (takeColours) {
      // a new picture starts centred and filling the panel (not where the last one was moved to)
      Object.assign(S, { imageX: 0, imageY: 0, imageScale: 1, imageRotate: 0 });
      const n = Math.max(1, S.colorCount);
      const cols = imageColours(img, n);
      if (cols.length) S.palette = fitBrands([...cols, ...S.palette.slice(cols.length)]);
    }
    syncControls(); // also shows the picture's zoom / position / rotation sliders
    schedule();
    done();
  };
  img.src = url;
  });
}

// The panel takes its shape from a picture: its silhouette (see silhouette.js).
// fresh: picked just now (not from a saved design): the panel switches to it,
// gets its proportions, and the pieces along the outline get smaller.
function setShapeImage(url, fresh = false) {
  return new Promise((done) => {
  const img = new Image();
  img.onerror = () => done();
  img.onload = () => {
    const sil = makeSilhouette(img);
    if (!sil) { alert('No shape found in this picture: it seems to be all background.'); return done(); }
    setSilhouette(sil); shapeURL = url;
    // a saved design keeps its own palette (picked filaments included)
    if (!fresh) paletteFrom = { sil, n: Math.max(1, S.colorCount) };
    if (fresh) {
      S.shape = 'image';
      if (S.grid === 'voronoi') { if (S.sizeVar > 0) S.sizePattern = 'outline'; } else if (!S.edgeRefine) S.edgeRefine = 1;
      keepAspect('width');
      requestFit();
    }
    syncControls(); schedule();
    done();
  };
  img.src = url;
  });
}
const ctrlOf = (k) => SECTIONS.flatMap(([, cs]) => cs).find((c) => c.k === k);
// A picture as the panel shape keeps its proportions: width and height move together
function keepAspect(changed) {
  const sil = shapeSil();
  if (!sil) return;
  const W = ctrlOf('width'), H = ctrlOf('height'), a = sil.aspect;
  if (changed === 'height') S.width = Math.round(S.height * a); else S.height = Math.round(S.width / a);
  const fit = (w) => { S.width = Math.round(w); S.height = Math.round(w / a); };
  if (S.height > H.max) fit(H.max * a);
  if (S.height < H.min) fit(H.min * a);
  if (S.width > W.max) fit(W.max);
  if (S.width < W.min) fit(W.min);
}
// The shape picture's main colours for the current colour count (kept until either changes)
let shapeCols = null;
// the picture and colour count the palette was last taken from: it is taken
// once (new picture or other colour count), after that the colours and
// filaments are yours to change
let paletteFrom = { sil: null, n: 0 };
function shapeColours() {
  const sil = shapeSil();
  if (!sil) return null;
  const n = Math.max(1, S.colorCount);
  if (!shapeCols || shapeCols.sil !== sil || shapeCols.n !== n) shapeCols = { sil, n, refs: silColours(sil, n) };
  return shapeCols.refs.length ? shapeCols : null;
}

// Panel proportions = the picture's: the width stays (unless the height would
// leave its slider's range), the picture goes back to centred at zoom 1, so it
// covers the panel exactly: all of it is on the art.
function fitPanelToImage() {
  if (!imageEl) return;
  const a = imageEl.width / imageEl.height;
  const lim = (k) => SECTIONS.flatMap(([, cs]) => cs).find((c) => c.k === k);
  const W = lim('width'), H = lim('height');
  const r10 = (v) => Math.round(v / 10) * 10;
  let w = S.width, h = r10(w / a);
  if (h > H.max) { h = H.max; w = r10(h * a); }
  if (h < H.min) { h = H.min; w = r10(h * a); }
  S.width = Math.max(W.min, Math.min(W.max, w));
  S.height = Math.max(H.min, Math.min(H.max, h));
  Object.assign(S, { imageX: 0, imageY: 0, imageScale: 1, imageRotate: 0 });
  requestFit(); syncControls(); schedule();
}

// The picture's main colours for the current colour count (kept until either changes)
let picCols = { img: null, n: 0, cols: null };
function pictureColours() {
  const n = Math.max(1, S.colorCount);
  if (picCols.img !== imageEl || picCols.n !== n) picCols = { img: imageEl, n, cols: imageColours(imageEl, n) };
  return picCols.cols;
}

// The n main colours of a picture: k-means on a small copy, dark -> light.
function imageColours(img, n) {
  const W = 80, H = Math.max(1, Math.round(80 * img.height / img.width));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data, px = [];
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] >= 128) px.push([d[k], d[k + 1], d[k + 2]]);
  return mainColours(px, n);
}

// ---------- three.js ----------
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d9d6cf');
const camera = new THREE.PerspectiveCamera(35, 1, 1, 20000);
camera.position.set(0, -250, 1400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const sky = new THREE.HemisphereLight('#ffffff', '#8a8378', 1.1);
scene.add(sky);
const sun = new THREE.DirectionalLight('#fff6ea', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const wall = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 1 }));
wall.position.z = -6;
wall.receiveShadow = true;
scene.add(wall);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(20000, 6000), new THREE.MeshStandardMaterial({ color: '#cfc6b8', roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.position.z = 3000 - 200; // starts behind the wall, runs 5.8 m into the room
floor.receiveShadow = true;
floor.visible = false;
scene.add(floor);

const group = new THREE.Group();
scene.add(group);

function disposeGroup() {
  for (const ch of [...group.children]) { ch.geometry.dispose(); [ch.material].flat().forEach((m) => m.dispose()); group.remove(ch); }
}

// The LEDs behind the panel (src/glow.js)
let glow = null;
const isClear = (hex) => filamentFor(hex)?.finish === 'translucent';
function setGlow(light) {
  glow?.dispose();
  glow = light && S.lightGlow ? makeGlow(light.rings, light.depth, Math.max(S.width, S.height), S.ledColor) : null;
}
const litTile = (m) => (glow ? litFromBehind(m, glow, { clear: isClear(S.tileColor) ? 1.5 : 0 }) : m);
// blades: light comes through the tile, or straight through its lightweight windows
function litBlade(m, hex) {
  if (!glow) return m;
  const through = isClear(S.tileColor) ? 1 : S.lightweight ? 0.6 : 0;
  return litFromBehind(m, glow, isClear(hex) ? { clear: 1.5 * through } : { spill: isClear(S.tileColor) ? S.tileColor : null });
}

// The frame: in a clear filament it lets the LEDs' light out at the sides and glows
function frameMaterial() {
  const hex = frameColour(S);
  if (!isClear(hex)) return new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, flatShading: true });
  const m = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.3, transparent: true, opacity: 0.6, clearcoat: 0.5, flatShading: true, depthWrite: false });
  if (glow) { m.emissive = new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.5).multiply(glow.led); m.emissiveIntensity = 0.55; }
  return m;
}

// The light in the room: 1 is day, 0 is off. It fades when the switch is used.
const ROOM = new THREE.Color('#d9d6cf');
let roomNow = null, roomTime = 0; // null: nothing drawn yet, the first picture has the right light at once
const roomGoal = () => (lightOn(S) ? Math.max(0, Math.min(100, S.roomLight ?? 100)) / 100 : 1);
function setRoom(v) {
  roomNow = v;
  const l = 0.006 + 0.994 * v * v; // even steps for the eye; off keeps a trace, so shapes stay readable
  sky.intensity = 1.1 * l; sun.intensity = 2.2 * l;
  renderer.toneMappingExposure = 1 + 0.35 * (1 - v); // the eye gets used to the dark
  scene.background.copy(ROOM).multiplyScalar(l);
  for (const m of group.children) for (const mat of [m.material].flat()) {
    if (mat.userData.selfLit) mat.emissiveIntensity = mat.userData.selfLit * l;
    if (mat.userData.shimmer) mat.opacity = mat.userData.shimmer * (1 - 0.88 * v); // hardly seen by day
    if (mat.userData.env) mat.envMapIntensity = mat.userData.env * l;
  }
}

function rebuildScene() {
  disposeGroup();
  // T = how far the art's back sits in front of whatever carries it
  const T = tiles ? S.tileThickness : S.board ? 0 : 4;
  const light = tiles?.plan.light, lift = light ? light.depth : 0; // the light frame holds the art off the wall
  setGlow(light);
  sceneExt = Math.max(S.width, S.height);
  if (S.board) {
    const { mesh, ext } = boardMesh(S, boardContent(S, layout, tiles));
    mesh.position.z = -T - lift;
    group.add(mesh);
    sceneExt = Math.max(sceneExt, 2 * ext);
    wall.position.z = -T - lift - S.boardThickness - 12; // board hangs slightly off the wall
  } else wall.position.z = -T - lift - 2;
  // Wall tiles off (and no board): only the blades, no wall behind them, so they can be seen from the back too
  wall.visible = S.mount || S.board;
  tileMeshes = []; frameMeshes = [];
  if (tiles) {
    tiles.sections.forEach((cs, i) => {
      // quick version: the flat tile with its lightweight windows
      const flat = tiles.holes[i] ? cs.subtract(tiles.holes[i]) : null;
      const man = (flat || cs).extrude(T);
      const g = geometryFrom(fromManifold(man), -T);
      man.delete(); if (flat) flat.delete();
      const col = new THREE.Color(S.tileColor).offsetHSL(0, 0, i % 2 ? -0.04 : 0);
      const mesh = new THREE.Mesh(g, litTile(new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, flatShading: true })));
      mesh.receiveShadow = true; mesh.castShadow = true;
      group.add(mesh);
      tileMeshes.push(mesh);
    });
    if (light) for (const seg of light.segments) {
      const g = geometryFrom(lightSegment(Wasm, S, tiles.plan, seg, true).mesh, -T - lift);
      const mesh = new THREE.Mesh(g, frameMaterial());
      mesh.receiveShadow = true; mesh.castShadow = !isClear(frameColour(S));
      group.add(mesh);
      frameMeshes.push(mesh);
    }
    scheduleTileDetail();
  } else if (!S.board && S.mount) addBoard();
  pieceMeshes = []; pieceJob = null;
  if (S.showPieces) addPieces();
  // what the camera and the sun must cover
  const half = S.board ? sceneExt / 2 : Math.max(S.width, S.height) / 2;
  sceneBox = { x0: -half, x1: half, y0: -half, y1: half };
  artHalf = half;
  humanBox = null;
  if (S.human) addHuman(half, T);
  else floor.visible = false;
  if (glow && !S.board && S.showPieces) {
    // what the wall round the panel gets: the average colour of what glows
    const seen = layout.pieces.map((p) => S.palette[p.color]).filter(isClear), c = new THREE.Color(0, 0, 0);
    for (const hex of seen) c.add(new THREE.Color(hex));
    c.multiplyScalar((isClear(S.tileColor) || S.lightweight ? 1 : 0) / Math.max(1, layout.pieces.length));
    if (isClear(S.tileColor)) c.add(new THREE.Color(S.tileColor).multiplyScalar(0.12));
    // a clear frame lets light out at the sides, right onto the wall
    if (isClear(frameColour(S))) c.add(new THREE.Color(frameColour(S)).lerp(new THREE.Color('#ffffff'), 0.5).multiplyScalar(0.45));
    // (the strip's own colour comes on top, in the sheet's material)
    group.add(wallShimmer(glow, c, wall.position.z + 0.5));
  }
  finishScene();
  setRoom(roomNow ?? roomGoal());
}

let sceneExt = 600;
let tileMeshes = [], frameMeshes = [];

function geometryFrom(m, dz = 0) {
  const arr = [];
  for (const tr of m.tris) for (const vi of tr) { const v = m.verts[vi]; arr.push(v[0], v[1], v[2] + dz); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}

// Tile detail (screw countersinks, pockets, numbers; pins and tabs as plain boxes).
// It is heavier, so it is built tile by tile once editing has paused.
let detailTimer = null;
function scheduleTileDetail() {
  clearTimeout(detailTimer);
  detailTimer = setTimeout(buildTileDetail, 450);
}
async function buildTileDetail() {
  const job = tiles;
  if (!job || !Wasm) return;
  for (let i = 0; i < job.plan.tiles.length; i++) {
    await new Promise((r) => setTimeout(r, 0));
    if (tiles !== job || !tileMeshes[i]) return; // the design changed meanwhile
    try {
      const { mesh } = tileSolid(Wasm, S, job.plan, job.plan.tiles[i], job.sections[i], job.holes[i], !S.fullDetail); // pins and tabs as boxes unless the full geometry is asked for
      const g = geometryFrom(mesh, -S.tileThickness);
      tileMeshes[i].geometry.dispose();
      tileMeshes[i].geometry = g;
    } catch (e) { console.warn('tile detail failed', e); }
  }
}
let sceneBox = { x0: -300, x1: 300, y0: -300, y1: 300 }; // art + person + floor (sun, shadows)
let artHalf = 300;      // half size of the art (incl. board); the camera orbits its centre
let humanBox = null;    // { x1, y1 } right edge and head of the person, or null

// Scale figure standing on the floor to the right of the art.
function addHuman(half, T) {
  const H = S.humanHeight * 10;                      // cm -> mm
  // floor below the panel centre; never above the art's bottom edge
  const floorY = Math.min(-S.hangHeight * 10, -half - 100);
  const x = half + 250 + 0.16 * H;                   // a step to the right of the art
  const z = 300;                                     // standing a little in front of the wall
  for (const m of humanFigure(H)) {
    m.position.x += x; m.position.y += floorY; m.position.z += z;
    m.userData.human = true;
    group.add(m);
  }
  floor.visible = true;
  floor.position.y = floorY;
  sceneBox = {
    x0: Math.min(sceneBox.x0, x - 0.2 * H), x1: Math.max(sceneBox.x1, x + 0.2 * H),
    y0: Math.min(sceneBox.y0, floorY), y1: Math.max(sceneBox.y1, floorY + H),
  };
  humanBox = { x1: x + 0.2 * H, y1: floorY + H };
}

function addBoard() {
  const shape = new THREE.Shape((layout.cut || shapeOutline(S)).map(([x, y]) => new THREE.Vector2(x * 1.0, y * 1.0)));
  const board = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.9 }),
  );
  board.position.z = -4.01;
  board.receiveShadow = true; board.castShadow = true;
  group.add(board);
}

function addPieces() {
  const n = Math.max(1, S.colorCount);
  const buffers = Array.from({ length: n }, () => []);
  for (const p of layout.pieces) {
    const m = pieceMesh(S, p);
    const out = buffers[p.color];
    for (const [a, b, c] of m.tris) for (const vi of [a, b, c]) {
      const v = m.verts[vi];
      out.push(v[0] + p.x, v[1] + p.y, v[2]);
    }
  }
  buffers.forEach((arr, c) => {
    if (!arr.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, pieceMaterial(S.palette[c]));
    mesh.userData.colour = c;
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (mesh.material.transparent) mesh.renderOrder = 1;
    group.add(mesh);
    pieceMeshes[c] = mesh;
  });
  if (S.fullDetail && !S.mount) schedulePieceDetail();
}

// Full blade geometry (sockets, keyholes, back numbers), as in the print kit.
// Built piece by piece after the quick preview; each colour is swapped in when done.
let pieceMeshes = [], pieceJob = null, pieceTimer = 0;
function schedulePieceDetail() {
  const job = pieceJob = { layout, meshes: pieceMeshes };
  clearTimeout(pieceTimer);
  pieceTimer = setTimeout(() => buildPieceDetail(job), 450);
}
async function buildPieceDetail(job) {
  if (!Wasm) return;
  const n = job.meshes.length;
  for (let c = 0; c < n; c++) {
    if (!job.meshes[c]) continue;
    const arr = [];
    for (const p of job.layout.pieces) {
      if (p.color !== c) continue;
      await new Promise((r) => setTimeout(r, 0));
      if (pieceJob !== job) return; // the design or view changed meanwhile
      let m;
      try { m = rotateMesh(pieceSolid(Wasm, S, p), p.theta); } catch (e) { console.warn('blade detail failed', e); m = pieceMesh(S, p); }
      for (const [a, b, cc] of m.tris) for (const vi of [a, b, cc]) { const v = m.verts[vi]; arr.push(v[0] + p.x, v[1] + p.y, v[2]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    job.meshes[c].geometry.dispose();
    job.meshes[c].geometry = g;
  }
}

// Preview finish of a palette colour: wood pieces get that look,
// printed ones the look of the known filament.
let studioEnv = null; // soft studio reflections (silk filaments)
function studio() {
  if (!studioEnv) studioEnv = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  return studioEnv;
}
function pieceMaterial(hex) {
  if (S.craft === 'wood') return woodMaterial(hex);
  const f = filamentFor(hex);
  if (f?.finish === 'silk') {
    const m = new THREE.MeshStandardMaterial({ color: hex, metalness: 0.55, roughness: 0.3, envMap: studio(), envMapIntensity: 0.9, flatShading: true });
    m.userData.env = 0.9;
    if (f.dual) dualColour(m, f.dual);
    return litBlade(m, hex);
  }
  if (f?.finish === 'translucent') {
    const m = new THREE.MeshPhysicalMaterial({
      color: hex, roughness: 0.25, transparent: true, opacity: 0.72,
      emissive: hex, emissiveIntensity: 0.18, clearcoat: 0.6, flatShading: true,
    });
    m.userData.selfLit = 0.18;
    return litBlade(m, hex);
  }
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: f?.finish === 'matte' ? 0.85 : f?.finish === 'glossy' ? 0.4 : 0.55, flatShading: true });
  if (f?.dual) dualColour(m, f.dual);
  return litBlade(m, hex);
}

// Wood: the palette colour is the wood tone (or stain); a procedural grain
// runs along the panel's X axis (the pieces have no UVs, so it uses the
// world position: wavy year rings plus fine pores).
function woodMaterial(hex) {
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, flatShading: true });
  m.customProgramCacheKey = () => 'wood-grain';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vWoodPos;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vWoodPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    sh.fragmentShader = 'varying vec3 vWoodPos;\n' + sh.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
  float wob = sin(vWoodPos.x * 0.013) * 14.0 + sin(vWoodPos.x * 0.041 + vWoodPos.y * 0.02) * 5.0 + sin(vWoodPos.x * 0.11) * 1.2;
  float d = vWoodPos.y + wob + vWoodPos.z * 0.8;
  float ring = fract(d * (0.11 + 0.03 * sin(d * 0.017)));
  float late = smoothstep(0.6, 0.85, ring) * (1.0 - smoothstep(0.85, 1.0, ring));
  float pore = fract(sin(dot(floor(vWoodPos.xy * vec2(0.6, 3.0)), vec2(12.9898, 78.233))) * 43758.5453);
  diffuseColor.rgb *= mix(1.06, 0.72, late) * (0.96 + 0.06 * pore);`,
    );
  };
  return m;
}

// Dual-colour (coextruded) silk: each face shows one colour or the other
// depending on which way it faces you, so the colour shifts as you move.
function dualColour(m, [a, b]) {
  m.color.set('#ffffff');
  m.customProgramCacheKey = () => 'dual-colour';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.dualA = { value: new THREE.Color(a) };
    sh.uniforms.dualB = { value: new THREE.Color(b) };
    sh.fragmentShader = 'uniform vec3 dualA;\nuniform vec3 dualB;\n' + sh.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n  diffuseColor.rgb *= mix(dualA, dualB, smoothstep(-0.3, 0.3, normal.x + 0.35 * normal.y));',
    );
  };
}

// Swatch background: a split for dual-colour filaments
function swatchBg(hex) {
  const d = filamentFor(hex)?.dual;
  return d ? `linear-gradient(135deg, ${d[0]} 50%, ${d[1]} 50%)` : hex;
}

// ---------- Filament makers ----------
// S.brands: the makers the colours come from. [] = any colour (RGB).
let brandMix = false; // "Mix makers" picked (stays on with a single tick)
function setBrands(ids) {
  S.brands = BRAND_IDS.filter((id) => ids.includes(id));
  if (S.brands.length > 1) brandMix = true;
  S.palette = fitBrands(S.palette);
  fitTile();
  syncControls(); schedule();
}
// a palette moved onto the makers' nearest filaments (unchanged for RGB)
function fitBrands(palette) {
  return isPrint() && S.brands?.length ? snapPalette(palette, S.brands, S.colorCount) : palette;
}
// the wall tiles' colour moved onto the makers' nearest filament, like the palette
function fitTile() {
  if (isPrint() && S.brands?.length) for (const k of ['tileColor', 'frameColor']) S[k] = snapPalette([S[k] || DEFAULTS[k]], S.brands, 1)[0];
}
// Filament pickers: one per colour, a button with a swatch that opens a
// searchable list of swatches (own shelf, then each picked maker by line).
// A native <select> cannot show colours on every system.
const escHTML = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function filamentGroups() {
  const groups = [['My filaments', FILAMENTS.map((f) => ({ f, label: f.name }))]];
  const many = S.brands.length > 1;
  for (const id of S.brands) {
    const lines = new Map();
    for (const f of brandFilaments(id)) { if (!lines.has(f.line)) lines.set(f.line, []); lines.get(f.line).push({ f, label: many ? `${BRANDS[id].name} ${f.colour}` : f.colour }); }
    for (const [line, list] of lines) groups.push([`${BRANDS[id].name} · ${line}`, list]);
  }
  return groups;
}
// Hovering a swatch shows it on the pieces right away: only the material of
// that colour's mesh is swapped (no rebuild); leaving the list puts it back.
let hoverPreview = null; // { mesh, original }
function previewColour(i, hex) {
  if (i === 'tile') {
    hoverPreview = { tile: true };
    tileMeshes.forEach((m, k) => m.material.color.set(hex).offsetHSL(0, 0, k % 2 ? -0.04 : 0));
    return;
  }
  if (i === 'frame') {
    hoverPreview = { frame: true };
    frameMeshes.forEach((m) => m.material.color.set(hex));
    return;
  }
  if (hoverPreview?.tile || hoverPreview?.frame) endPreview();
  const mesh = group.children.find((m) => m.userData.colour === i);
  if (!mesh) return;
  if (!hoverPreview || hoverPreview.mesh !== mesh) { endPreview(); hoverPreview = { mesh, original: mesh.material }; }
  if (mesh.material !== hoverPreview.original) mesh.material.dispose();
  mesh.material = pieceMaterial(hex);
  mesh.renderOrder = mesh.material.transparent ? 1 : 0;
}
function endPreview() {
  if (!hoverPreview) return;
  if (hoverPreview.frame) {
    frameMeshes.forEach((m) => m.material.color.set(frameColour(S)));
    hoverPreview = null;
    return;
  }
  if (hoverPreview.tile) {
    tileMeshes.forEach((m, k) => m.material.color.set(S.tileColor).offsetHSL(0, 0, k % 2 ? -0.04 : 0));
    hoverPreview = null;
    return;
  }
  const { mesh, original } = hoverPreview;
  if (mesh.material !== original) { mesh.material.dispose(); mesh.material = original; mesh.renderOrder = original.transparent ? 1 : 0; }
  hoverPreview = null;
}

let openPicker = null;
function closePicker() {
  endPreview();
  if (!openPicker) return;
  openPicker.classList.remove('open');
  openPicker.querySelector('.fpick-pop').innerHTML = '';
  openPicker = null;
}
document.addEventListener('pointerdown', (e) => { if (openPicker && !openPicker.contains(e.target)) closePicker(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openPicker) { const b = openPicker.querySelector('.fpick-btn'); closePicker(); b.focus(); } });
// i: palette slot 0..5, or 'tile' / 'frame' for the wall tiles and the light frame
const SLOTS = { tile: 'tileColor', frame: 'frameColor' };
const slotColour = (i) => (i in SLOTS ? S[SLOTS[i]] : S.palette[i]);
function filamentPicker(i) {
  const el = document.createElement('div');
  el.className = 'fpick';
  el.innerHTML = '<button type="button" class="fpick-btn" aria-haspopup="listbox"><i></i><span></span></button><div class="fpick-pop"></div>';
  const btn = el.querySelector('.fpick-btn'), pop = el.querySelector('.fpick-pop');
  btn.onclick = () => {
    if (openPicker === el) { closePicker(); return; }
    closePicker();
    openPicker = el;
    el.classList.add('open');
    const cur = String(slotColour(i)).toLowerCase();
    pop.innerHTML = '<input type="search" class="fpick-find" placeholder="Search colours…" aria-label="Search colours" /><div class="fpick-list" role="listbox"></div>';
    const list = pop.querySelector('.fpick-list');
    list.innerHTML = filamentGroups().map(([title, items]) => `<div class="fpick-group"><b>${escHTML(title)}</b>` +
      items.map(({ f, label }) => `<button type="button" role="option" data-hex="${f.hex}" data-find="${escHTML((title + ' ' + label).toLowerCase())}"${f.hex === cur ? ' aria-selected="true" class="sel"' : ''}><i style="background:${swatchBg(f.hex)}"></i>${escHTML(label)}</button>`).join('') + '</div>').join('');
    list.onpointerover = (e) => { const b = e.target.closest('button[data-hex]'); if (b) previewColour(i, b.dataset.hex); };
    list.onpointerleave = () => endPreview();
    list.onfocusin = (e) => { const b = e.target.closest('button[data-hex]'); if (b) previewColour(i, b.dataset.hex); };
    list.onclick = (e) => {
      const b = e.target.closest('button[data-hex]'); if (!b) return;
      if (i in SLOTS) S[SLOTS[i]] = b.dataset.hex; else S.palette[i] = b.dataset.hex;
      closePicker(); syncControls(); schedule(); btn.focus();
    };
    const find = pop.querySelector('.fpick-find');
    find.oninput = () => {
      const q = find.value.trim().toLowerCase();
      for (const g of list.children) {
        let any = false;
        for (const b of g.querySelectorAll('button')) { const hit = !q || b.dataset.find.includes(q); b.hidden = !hit; any ||= hit; }
        g.hidden = !any;
      }
    };
    find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button:not([hidden])')?.click(); } };
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    find.focus();
  };
  return el;
}

// Keep the filament pickers in step with the palette
function syncFilaments() {
  const show = (el, hex, label) => {
    const f = filamentFor(hex);
    el.querySelector('.fpick-btn i').style.background = swatchBg(hex);
    el.querySelector('.fpick-btn span').textContent = `${label}: ${f ? f.name : `custom ${hex}`}`;
    el.querySelector('.fpick-btn').title = f ? f.name : hex;
  };
  document.querySelectorAll('.filaments .fpick').forEach((el, i) => show(el, S.palette[i], `Colour ${i + 1}`));
  document.querySelectorAll('.tilecolour .fpick').forEach((el) => { const i = el.parentElement.dataset.slot; show(el, slotColour(i), i === 'frame' ? 'Frame' : 'Tiles'); });
}

function finishScene() {
  const b = sceneBox;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const ext = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  sun.target.position.set(cx, cy, 0);
  sun.position.set(cx - ext * 0.6, cy + ext * 0.9, ext * 0.9);
  const cam = sun.shadow.camera;
  cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext; cam.near = 1; cam.far = ext * 4;
  cam.updateProjectionMatrix();
}

// Camera framing. The camera orbits the centre of the art. It is only placed on
// purpose: on load, preset, project load, person/board toggle and "Fit view".
// Edits never reset it; if the art grows past what the last fit showed and you
// have not moved the camera since, it pulls back (keeping its angle).
let lastFitDistance = 0;
let cameraMovedByUser = false;
let fitNext = true;
controls.addEventListener('start', () => { cameraMovedByUser = true; });

function fitDistance() {
  const hw = Math.max(artHalf, humanBox ? humanBox.x1 : 0);   // half width around the art centre
  const hh = Math.max(artHalf, humanBox ? humanBox.y1 : 0);   // half height (art, or the person's head)
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  return Math.max(hh / tan, hw / (tan * Math.max(0.3, camera.aspect))) * 1.15;
}

function frameCamera(force) {
  const d = fitDistance();
  if (force) {
    camera.position.set(0, -d * 0.08, d);
    controls.target.set(0, 0, 0);
  } else {
    if (cameraMovedByUser || d <= lastFitDistance * 1.1) return;
    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, d);
  }
  lastFitDistance = d;
  cameraMovedByUser = false;
  controls.update();
}
function requestFit() { fitNext = true; }

function resize() {
  const r = view.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);

renderer.setAnimationLoop(() => {
  controls.update();
  const now = performance.now(), dt = Math.min(200, now - roomTime), goal = roomGoal();
  roomTime = now;
  if (roomNow !== null && roomNow !== goal) setRoom(Math.abs(goal - roomNow) < 0.01 ? goal : goal + (roomNow - goal) * Math.exp(-dt / 120));
  renderer.render(scene, camera); });

// ---------- placing the uploaded picture ----------
// "Move image": the picture lies see-through over the art; drag it with the
// mouse or a finger, the wheel zooms it. The orbit controls rest meanwhile.
const moveBtn = document.getElementById('moveImage');
let imageMode = false, overlay = null, overlaySrc = null;
const overlayZ = () => S.maxHeight + S.base + 15;
function placeOverlay() {
  if (!overlay || !imageEl) return;
  const pl = imagePlacement(imageEl, S);
  overlay.scale.set(pl.w, pl.h, 1);
  overlay.position.set(pl.x, pl.y, overlayZ());
  overlay.rotation.z = pl.rot;
}
function setImageMode(on) {
  on = on && !!imageEl && usesImage();
  imageMode = on;
  moveBtn.classList.toggle('active', on);
  controls.enabled = !on;
  renderer.domElement.style.cursor = on ? 'move' : '';
  if (on && (!overlay || overlaySrc !== imageEl)) {
    if (overlay) { scene.remove(overlay); overlay.material.map.dispose(); overlay.material.dispose(); overlay.geometry.dispose(); }
    const tex = new THREE.Texture(imageEl); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, depthTest: false }));
    overlay.renderOrder = 10;
    overlaySrc = imageEl;
    scene.add(overlay);
  }
  if (overlay) overlay.visible = on;
  placeOverlay();
}
function syncImageBtn() {
  moveBtn.hidden = !(imageEl && usesImage());
  if (moveBtn.hidden) { if (imageMode) setImageMode(false); }
  else if (imageMode) setImageMode(true); // keeps the overlay on the current picture and place
}
moveBtn.onclick = () => setImageMode(!imageMode);
// where the pointer meets the plane the picture lies in (panel mm)
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pointOnArt(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -overlayZ()), new THREE.Vector3());
}
let dragFrom = null, dragTimer = 0;
const clampTo = (v, a, b) => Math.max(a, Math.min(b, v));
// While the picture is dragged only the see-through overlay moves; the art is
// built once the fingers (or the mouse button) let go, or the wheel rests.
function imageChanged() {
  placeOverlay();
  clearTimeout(dragTimer);
  if (!touches.size) dragTimer = setTimeout(applyImage, 300); // the wheel
}
function applyImage() { clearTimeout(dragTimer); dragTimer = 0; syncControls(); schedule(); }
// One finger (or the mouse) moves the picture; two fingers also zoom and turn
// it around the point between them, so it stays under the fingers.
const touches = new Map(); // pointerId -> panel point (mm)
const r3 = (v) => Math.round(v * 1000) / 1000;
function startGesture() {
  const pts = [...touches.values()];
  const c = { x: S.imageX * S.width / 2, y: S.imageY * S.height / 2 }; // picture centre, mm
  if (pts.length >= 2) {
    const [a, b] = pts;
    dragFrom = { two: true, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1,
      ang: Math.atan2(b.y - a.y, b.x - a.x), cx: c.x, cy: c.y, scale: S.imageScale, rot: S.imageRotate };
  } else if (pts.length === 1) {
    dragFrom = { two: false, x: pts[0].x, y: pts[0].y, cx: c.x, cy: c.y };
  } else dragFrom = null;
}
function setCentre(x, y) {
  S.imageX = r3(clampTo(x / (S.width / 2), -1.5, 1.5));
  S.imageY = r3(clampTo(y / (S.height / 2), -1.5, 1.5));
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!imageMode) return;
  const p = pointOnArt(e);
  if (!p) return;
  touches.set(e.pointerId, { x: p.x, y: p.y });
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
  startGesture();
  e.preventDefault();
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!imageMode || !dragFrom || !touches.has(e.pointerId)) return;
  const p = pointOnArt(e);
  if (!p) return;
  touches.set(e.pointerId, { x: p.x, y: p.y });
  const f = dragFrom;
  if (!f.two) {
    setCentre(f.cx + p.x - f.x, f.cy + p.y - f.y);
  } else {
    const [a, b] = [...touches.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const k = clampTo(f.scale * (Math.hypot(b.x - a.x, b.y - a.y) / f.d), 0.2, 5) / f.scale;
    const da = Math.atan2(b.y - a.y, b.x - a.x) - f.ang;
    // the picture centre, turned and scaled around the first midpoint, then moved with the fingers
    const vx = (f.cx - f.mx) * k, vy = (f.cy - f.my) * k;
    setCentre(mx + vx * Math.cos(da) - vy * Math.sin(da), my + vx * Math.sin(da) + vy * Math.cos(da));
    S.imageScale = r3(f.scale * k);
    let rot = f.rot + (da * 180) / Math.PI;
    rot = ((rot + 540) % 360) - 180; // stay within -180..180
    S.imageRotate = Math.round(rot);
  }
  imageChanged();
});
const endDrag = (e) => {
  if (!touches.delete(e.pointerId)) return;
  startGesture(); // a finger lifted: carry on with the one left
  if (!touches.size) { applyImage(); closeURLEntry(); }
};
renderer.domElement.addEventListener('pointerup', endDrag);
renderer.domElement.addEventListener('pointercancel', endDrag);
renderer.domElement.addEventListener('wheel', (e) => {
  if (!imageMode) return;
  e.preventDefault();
  S.imageScale = Math.round(clampTo(S.imageScale * Math.exp(-e.deltaY * 0.001), 0.2, 5) * 1000) / 1000;
  imageChanged();
}, { passive: false });

// ---------- regenerate ----------
let pending = false;
function schedule() {
  updateURL();
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; regenerate(); });
}

const statsEl = document.getElementById('statsBody');
// Overhang warning, shown first in the details box (and flagged on the
// Details button when the box is closed)
// ---------- warnings ----------
// Every warning is a row in the details box. Hovering a row shows its blades in
// red. Its tick switches it off for this design: a safety fix stops (blades keep
// their lean or twist), a plain warning goes quiet. Any
// change to the design switches them all on again.
const warnOff = { key: '', off: new Set() };
const designKey = () => JSON.stringify({ ...S, human: 0, roomLight: 0, ledColor: 0 }); // the scale figure is not part of the design
let warnItems = []; // { id, text, cls: 'warn' | 'err', pieces, safety }
// "1 blade leans" / "2 blades lean"
const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function warningItems(L, shallowPieces) {
  const off = (id) => warnOff.off.has(id) || hiddenNotices.has(id); // safety fix off (here, or for good by its ×)
  const byN = new Map(L.pieces.map((p) => [p.n, p]));
  const items = [];
  const list = L.overhangs || [];
  if (list.length) {
    const err = L.overhangWorst > OVERHANG_ERROR;
    items.push({ id: 'overhang', cls: err ? 'err' : 'warn', pieces: list.map((o) => byN.get(o.n)).filter(Boolean),
      text: `<b>${err ? '⛔ Strong overhangs' : '⚠ Overhangs'}:</b> ${pl(list.length, 'piece leans', 'pieces lean')} out more than 45° (worst ${L.overhangWorst.toFixed(1)} mm too far). ${list.length > 1 ? 'They' : 'It'} ${err ? 'will not print cleanly without supports.' : 'may need supports.'} Less lean, twist or concavity, or more height, fixes it.` });
  }
  const free = L.pieces.filter((p) => p.overhangsBase);
  if (free.length) items.push({ id: 'free', cls: 'warn', pieces: free, text: `${pl(free.length, 'edge blade overhangs its', 'edge blades overhang their')} trimmed base by more than 45°: print ${free.length > 1 ? 'those' : 'it'} with supports` });
  if (off('lean') || L.shortened) items.push(off('lean')
    ? { id: 'lean', cls: 'err', safety: true, pieces: L.pieces.filter((p) => p.leanKept), text: `${pl(L.leanKept, 'blade keeps its full lean and touches', 'blades keep their full lean and touch')} a neighbour (no-touch safety off)` }
    : { id: 'lean', cls: 'warn', safety: true, pieces: L.pieces.filter((p) => p.shortened), text: `${pl(L.shortened, 'blade leans less so it does', 'blades lean less so they do')} not touch a neighbour` });
  if (off('twist') || L.untwisted) items.push(off('twist')
    ? { id: 'twist', cls: 'err', safety: true, pieces: L.pieces.filter((p) => p.twistKept), text: `${pl(L.twistKept, 'blade keeps its full twist and touches', 'blades keep their full twist and touch')} a neighbour (no-touch safety off)` }
    : { id: 'twist', cls: 'warn', safety: true, pieces: L.pieces.filter((p) => p.untwisted), text: `${pl(L.untwisted, 'blade twists less so it does', 'blades twist less so they do')} not touch a neighbour` });
  if (shallowPieces.length) items.push({ id: 'socket', cls: 'err', pieces: shallowPieces,
    text: `<b>⛔ Socket shows through:</b> on ${pl(shallowPieces.length, 'piece', 'pieces')} the click socket is too close to the blade's surface and opens out of its top or side. A thicker <b>Base</b>, or a bigger blade over the socket (more <b>Min height</b>, a larger <b>Footprint size</b>, less hollow sides or lean) fixes it.` });
  // the keyhole never takes a click pin; where the pins leave no room it moves off
  // centre (the panel then hangs crooked on one nail) or is left out
  const plan = tiles && tiles.plan;
  if (plan && lightOn(S)) {
    const light = plan.light;
    if (!light) items.push({ id: 'light', cls: 'err', pieces: [], text: '<b>⛔ No light frame:</b> the panel is too small or too narrow for it' });
    else if (light.loose.length > plan.tiles.length / 2 || !light.pins.length) items.push({ id: 'light', cls: 'warn', pieces: [], text: `Only ${plan.tiles.length - light.loose.length} of ${plan.tiles.length} tiles click onto the light frame, the others hang on their neighbours: use bigger tiles` });
    if (light && filamentFor(S.tileColor)?.finish !== 'translucent') items.push({ id: 'lightcolour', cls: 'warn', pieces: [], text: 'LED backlight: the wall tiles are not in a translucent filament, so hardly any light comes through. Pick a translucent one under Colour' });
    if (light && !isClear(frameColour(S)) && new THREE.Color(frameColour(S)).getHSL({}).l < 0.6) items.push({ id: 'framecolour', cls: 'warn', pieces: [], text: 'LED backlight: a dark light frame swallows much of the light. White (or another light colour) throws it back into the box' });
    if (light && S.keyhole && !light.keyhole) items.push({ id: 'keyhole', cls: 'warn', pieces: [], text: 'No room for the keyhole in the light frame: hang it with the wall screws' });
  }
  if (plan && S.keyhole && !lightOn(S)) {
    const kh = plan.keyhole;
    if (!kh) items.push({ id: 'keyhole', cls: 'warn', pieces: [], text: 'No room for the keyhole between the click pins: hang the panel with the wall screws (or use bigger pieces)' });
    else if (Math.abs(kh.offCentre) > 1.01) items.push({ id: 'keyhole', cls: 'warn', pieces: L.pieces.filter((p) => p.tile === kh.tile),
      text: `The keyhole sits ${Math.abs(kh.offCentre).toFixed(0)} mm off centre (click pins in the way): on one nail the panel hangs slightly crooked, so also use the wall screws` });
  }
  const nw = numbersWarning(L);
  if (nw) items.unshift(nw);
  return items;
}
// Which pieces get no number on the back. Takes a moment on big designs, so it
// runs shortly after the design stops changing; the export runs it again.
const numberCheck = { key: '', missing: [], timer: 0 };
function numbersWarning(L) {
  if (numberCheck.key !== designKey() || !numberCheck.missing.length) return null;
  const m = numberCheck.missing;
  const byN = new Map(L.pieces.map((p) => [p.n, p]));
  return { id: 'numbers', cls: 'err big', pieces: m.map((n) => byN.get(n)).filter(Boolean),
    text: `<b>⚠ No back number:</b> ${pl(m.length, 'piece has', 'pieces have')} no room for a number on the back (${m.slice(0, 12).join(', ')}${m.length > 12 ? ', …' : ''}). The print kit still exports: its README lists them at the top, find them by the plate .svg. A larger base "Size" or another "Edge cut" usually fixes it.` };
}
function unnumberedPieces() {
  return layout.pieces.filter((p) => { try { return !numberPlacement(S, p); } catch { return true; } }).map((p) => p.n);
}
function scheduleNumberCheck() {
  clearTimeout(numberCheck.timer);
  if (!S.mount || !S.backNumbers || !Wasm) return;
  const key = designKey();
  if (numberCheck.key === key) return;
  numberCheck.timer = setTimeout(() => {
    if (designKey() !== key) return;
    numberCheck.key = key;
    numberCheck.missing = unnumberedPieces();
    warnItems = warnItems.filter((w) => w.id !== 'numbers');
    const nw = numbersWarning(layout);
    if (nw) warnItems.unshift(nw);
    renderWarnings();
  }, 400);
}
// Why the print kit cannot be exported, or ''
function exportBlocker() {
  if (!Wasm) return 'The solid modelling library did not load, so the pieces get no numbers. Reload the page and try again.';
  if (!S.backNumbers) return 'Switch on "Number on back": without numbers nobody can tell where each piece goes.';
  // pieces without room for a number do not block: they get the big warning
  numberCheck.key = designKey(); numberCheck.missing = unnumberedPieces();
  return '';
}
// The × on a no-touch safety fix (lean, twist) switches the fix off and hides
// its warning (blades keep their full lean or twist); on "Blades touch" it only
// hides the error. Not saved: like the ticks, any change to the design or a
// reload brings them back. "Show" under the list brings them back now.
const hiddenNotices = new Set(); // cleared with warnOff (regenerate)
const isNotice = (w) => w.safety || w.id === 'touch';
const isHiddenNotice = (w) => isNotice(w) && hiddenNotices.has(w.id);
function renderWarnings() {
  const box = document.getElementById('warnList');
  if (!box) return;
  const shown = warnItems.filter((w) => !isHiddenNotice(w));
  const nHidden = warnItems.length - shown.length;
  box.innerHTML = shown.map((w) => {
    const off = warnOff.off.has(w.id);
    const tip = w.safety ? (off ? 'Safety fix off for this design: tick to switch it on again' : 'Safety fix on: untick to switch it off for this design')
      : (off ? 'Silenced for this design: tick to show it again' : 'Untick to silence this warning for this design');
    const hideTip = w.safety ? `Switch this fix off and hide the warning (blades keep their full ${w.id}) until the design changes` : 'Hide this error until the design changes';
    const hide = isNotice(w) ? `<button type="button" class="warn-hide" title="${hideTip}" aria-label="${hideTip}">×</button>` : '';
    return `<li class="${w.cls}${off ? ' off' : ''}" data-id="${w.id}"><input type="checkbox" ${off ? '' : 'checked'} title="${tip}" aria-label="${tip}" /><span>${w.text}</span>${hide}</li>`;
  }).join('') + (nHidden ? `<li class="warn-hidden-note">${pl(nHidden, 'warning', 'warnings')} hidden <button type="button" class="warn-show" title="Show them again (a no-touch fix switches on again)">Show</button></li>` : '');
  box.hidden = !warnItems.length;
  const showBtn = box.querySelector('.warn-show');
  if (showBtn) showBtn.onclick = () => {
    const relayout = warnItems.some((w) => w.safety && hiddenNotices.has(w.id));
    hiddenNotices.clear();
    if (relayout) schedule(); else renderWarnings();
  };
  for (const li of box.children) {
    const w = warnItems.find((x) => x.id === li.dataset.id);
    if (!w) continue;
    const hideBtn = li.querySelector('.warn-hide');
    if (hideBtn) hideBtn.onclick = () => {
      hiddenNotices.add(w.id); highlightPieces([]);
      if (w.safety) schedule(); else renderWarnings(); // a fix off: the layout changes
    };
    li.onmouseenter = () => highlightPieces(w.pieces);
    li.onmouseleave = () => highlightPieces([]);
    li.querySelector('input').onchange = (e) => {
      if (e.target.checked) warnOff.off.delete(w.id); else warnOff.off.add(w.id);
      if (w.safety) schedule(); // the layout changes
      else renderWarnings();
    };
  }
  // the badge on the closed details box counts only warnings that are on
  const on = warnItems.filter((w) => !warnOff.off.has(w.id) && !isHiddenNotice(w));
  const open = document.getElementById('statsOpen');
  open.classList.toggle('alert', on.length > 0);
  open.classList.toggle('alert-err', on.some((w) => w.cls === 'err'));
}
// Blades of a warning in red, over the normal ones (no rebuild)
let highlightMesh = null;
function highlightPieces(pieces) {
  if (highlightMesh) { group.remove(highlightMesh); highlightMesh.geometry.dispose(); highlightMesh.material.dispose(); highlightMesh = null; }
  if (!pieces.length || !S.showPieces) return;
  const arr = [];
  for (const p of pieces) {
    const m = pieceMesh(S, p);
    for (const [a, b, c] of m.tris) for (const vi of [a, b, c]) { const v = m.verts[vi]; arr.push(v[0] + p.x, v[1] + p.y, v[2]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  highlightMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#ff2a2a', emissive: '#b00000', emissiveIntensity: 0.7, roughness: 0.6, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  highlightMesh.renderOrder = 2;
  group.add(highlightMesh);
}
// Final no-touch check on the finished blades. It runs right after the picture
// is drawn, so moving a slider stays quick; its warning pops in when it is done.
let touchTimer = 0;
function checkTouches(L) {
  clearTimeout(touchTimer);
  touchTimer = setTimeout(() => {
    if (layout !== L || !L.touchCheck) return;
    const nums = new Set(L.touchCheck());
    if (!nums.size) return;
    const pieces = L.pieces.filter((p) => nums.has(p.n));
    warnItems.unshift({ id: 'touch', cls: 'err', pieces,
      text: `<b>⛔ Blades touch:</b> ${pl(pieces.length, 'piece still touches', 'pieces still touch')} a neighbour. Less lean or twist, a smaller footprint or a bigger gap fixes it.` });
    renderWarnings();
  }, 30);
}
// The details box can be closed; on phones it starts closed.
{
  let hidden = window.matchMedia('(max-width: 760px)').matches;
  try { const v = localStorage.getItem('wallart-stats'); if (v) hidden = v === 'hidden'; } catch { /* default */ }
  const set = (h) => { document.body.classList.toggle('stats-hidden', h); try { localStorage.setItem('wallart-stats', h ? 'hidden' : 'shown'); } catch { /* ignore */ } };
  document.body.classList.toggle('stats-hidden', hidden);
  document.getElementById('statsClose').onclick = () => set(true);
  document.getElementById('statsOpen').onclick = () => set(false);
}
let lastStats = { pieces: 0, plates: 0, grams: 0 };
// The price estimate is off for now: the request button stays, without a price.
// Set to true to show it again (next to the button and in the request).
const SHOW_PRICE = false;
let lastPrice = null;
const fmtGrams = (g) => (g >= 1000 ? (g / 1000).toFixed(2) + ' kg' : g.toFixed(0) + ' g');
function regenerate() {
  if (S.maxHeight < S.minHeight) S.maxHeight = S.minHeight;
  const sampler = imageEl ? createImageSampler(imageEl, S, pictureColours()) : null;
  const t0 = performance.now();
  // a changed design switches every warning on again
  const key = designKey();
  if (key !== warnOff.key) { warnOff.key = key; warnOff.off.clear(); hiddenNotices.clear(); }
  highlightMesh = null; // the scene is rebuilt below
  // a picture as the panel shape: the palette is always its main colours
  const sc = shapeColours();
  if (sc && (paletteFrom.sil !== sc.sil || paletteFrom.n !== sc.n)) {
    paletteFrom = { sil: sc.sil, n: sc.n };
    const pal = fitBrands([...sc.refs, ...S.palette.slice(sc.refs.length)]);
    if (JSON.stringify(pal) !== JSON.stringify(S.palette)) { S.palette = pal; syncControls(); updateURL(); }
  }
  layout = buildLayout(S, sampler, {
    keepLean: warnOff.off.has('lean') || hiddenNotices.has('lean'), keepTwist: warnOff.off.has('twist') || hiddenNotices.has('twist'),
    shapeColour: sc ? (poly) => silColourIndex(sc.sil, S, poly, sc.refs) : null,
  });
  syncImageBtn();
  syncBoardBtn?.();
  if (tiles) { tiles.sections.forEach((cs) => cs.delete()); tiles.holes.forEach((h) => h && h.delete()); tiles = null; }
  if (S.mount && Wasm && layout.pieces.length) {
    const plan = planTiles(S, layout);
    const sections = tileSections(Wasm, S, plan);
    const polygons = sections.map((cs) => cs.toPolygons().map((loop) => loop.map((p) => (Array.isArray(p) ? p : [p.x, p.y]))));
    const holes = plan.tiles.map((t, i) => tileHoles(Wasm, S, plan, t, sections[i]));
    tiles = { plan, sections, polygons, holes };
  }
  rebuildScene();
  frameCamera(fitNext);
  fitNext = false;
  const ms = performance.now() - t0;
  let plates = [];
  try { plates = packPlates(S, layout); } catch (e) { /* too big */ }
  const est = estimate(S, layout, tiles ? tiles.sections : null, tiles ? tiles.holes : null, tiles ? tiles.plan : null);
  lastStats = { pieces: layout.pieces.length, plates: plates.length, grams: est.grams };
  lastPrice = SHOW_PRICE ? estimatePrice(S, lastStats) : null;
  document.querySelector('#cta .price').hidden = !SHOW_PRICE;
  if (lastPrice) document.getElementById('priceRange').textContent = `${formatPrice(lastPrice.low)} – ${formatPrice(lastPrice.high)}`;
  if (lastPrice) document.getElementById('priceRange').title = `${lastPrice.printing === 'farm' ? 'printed by a print farm' : `about ${Math.round(lastPrice.hours)} printer hours`}, ready in about ${lastPrice.weeks} weeks`;
  const shallowPieces = S.mount && S.clickMount ? layout.pieces.filter((p) => socketTooShallow(S, p)) : [];
  warnItems = warningItems(layout, shallowPieces);
  const counts = Array.from({ length: S.colorCount }, (_, c) => layout.pieces.filter((p) => p.color === c).length);
  statsEl.innerHTML = `
    <ul id="warnList" class="warn-list"></ul>
    <div><b>${layout.pieces.length}</b> pieces</div>
    <div><b>${plates.length}</b> plates</div>
    <div><b>${fmtGrams(est.grams)}</b> ${(MATERIALS[S.material] || MATERIALS.pla).name} · ${est.metres.toFixed(0)} m</div>
    <div class="swatches">${counts.map((n, c) => `<span title="${filamentFor(S.palette[c]) ? filamentFor(S.palette[c]).name + ': ' : ''}${n} pieces, ${fmtGrams(est.perColor[c] || 0)}"><i style="background:${swatchBg(S.palette[c])}"></i>${n} · ${fmtGrams(est.perColor[c] || 0)}</span>`).join('')}${est.tileGrams ? `<span title="wall tiles${filamentFor(S.tileColor) ? ': ' + filamentFor(S.tileColor).name : ''}"><i style="background:${swatchBg(S.tileColor)}"></i>tiles · ${fmtGrams(est.tileGrams)}</span>` : ''}</div>
    ${tiles ? `<div><b>${tiles.plan.tiles.length}</b> wall tiles · ${tiles.plan.tiles.reduce((a, t) => a + t.screws.length, 0)} screws · ${tiles.plan.tabs.length} tabs${tiles.plan.connectors.length ? ` · ${tiles.plan.connectors.length} connectors` : ''}${tiles.plan.keyhole ? ' · keyhole' : ''}</div>` : ''}
    ${tiles?.plan.light ? `<div>Light frame: <b>${tiles.plan.light.segments.length}</b> parts · ${fmtGrams(est.frameGrams)} · ${(stripLength(tiles.plan) / 1000).toFixed(1)} m LED strip</div>` : ''}
    ${layout.trimmed || layout.dropped ? `<div>${layout.trimmed} edge pieces trimmed${layout.dropped ? `, ${layout.dropped} slivers left out` : ''}</div>` : ''}
    ${layout.cutLimited ? `<div>${layout.cutLimited} edge blades lean or twist less to stay inside the edge cut</div>` : ''}
    ${layout.smooth ? `<div>Smooth tops${layout.snapped ? `: ${layout.snapped} tips snapped to their neighbours` : ''}</div>` : ''}
    ${S.mount && !Wasm ? '<div class="warn">Solid modelling library did not load: tiles and back numbers are off</div>' : ''}
    <div class="muted">${ms.toFixed(0)} ms</div>`;
  renderWarnings();
  scheduleNumberCheck();
  if (!mapEl.hidden) showMap();
  checkTouches(layout);
}

// ---------- map view ----------
const mapEl = document.getElementById('map');
function showMap() { mapEl.innerHTML = assemblySVG(S, layout, tiles).replace(/width="[^"]+mm" height="[^"]+mm"/, 'width="100%" height="100%"'); }
// one toggle: 3D view <-> assembly map
document.getElementById('viewToggle').onclick = () => {
  const toMap = mapEl.hidden;
  if (toMap) showMap();
  mapEl.hidden = !toMap;
  document.getElementById('seg3d').classList.toggle('on', !toMap);
  document.getElementById('segMap').classList.toggle('on', toMap);
};

// ---------- file actions ----------
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// The pictures a design is made from (shape picture, photo for the height /
// colour pattern) go to /api/picture, which keeps each picture once and gives
// back its ref; the design's settings carry the refs (imageRef, shapeImageRef),
// so the gallery can give the design back with its pictures. Each picture is
// sent once per visit. The original file is kept as it is; only a picture too
// big for the database (or of an odd type) is redrawn, at up to 2048 px, which
// is still far more than the 420-512 px the app reads it at.
const PIC_OK = /^data:image\/(png|jpeg|webp|gif);base64,/;
const PIC_MAX_CHARS = 1_800_000, PIC_MAX_SIDE = 2048;
const sentPictures = new Map(); // data URL -> Promise<ref | null>
const knownRefs = new Map();    // data URL -> ref, once stored (the share link carries it)
const PRESET_PIC = /^presets\/[\w.-]+$/; // a built-in preset's picture: a file of the site
function storablePicture(url, png) {
  if (PIC_OK.test(url) && url.length <= PIC_MAX_CHARS) return Promise.resolve(url);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => {
      let k = Math.min(1, PIC_MAX_SIDE / Math.max(img.width, img.height));
      for (let tries = 0; tries < 8; tries++, k *= 0.75) {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
        const ctx = cv.getContext('2d');
        if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); }
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        // a shape picture keeps its transparency (the silhouette can come from it)
        const out = png ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.92);
        if (out.length <= PIC_MAX_CHARS) return resolve(out);
      }
      reject(new Error('picture too big'));
    };
    img.src = url;
  });
}
function uploadPicture(url, png) {
  if (!sentPictures.has(url)) {
    sentPictures.set(url, (async () => {
      const body = await storablePicture(url, png);
      const r = await fetch('/api/picture', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
      if (!r.ok) throw new Error('picture not stored: ' + r.status);
      const ref = (await r.json()).ref || null;
      if (ref) knownRefs.set(url, ref);
      return ref;
    })().catch((e) => { console.warn(e); sentPictures.delete(url); return null; }));
  }
  return sentPictures.get(url);
}
// refs of the pictures this design uses ({} when none); a built-in preset's
// picture is a file of the site: its path is the ref
async function pictureRefs() {
  const out = {};
  if (imageDataURL && usesImage()) { const r = await uploadPicture(imageDataURL, false); if (r) out.imageRef = r; }
  if (S.shape === 'image' && shapeURL) {
    const r = PRESET_PIC.test(shapeURL) ? shapeURL : await uploadPicture(shapeURL, true);
    if (r) out.shapeImageRef = r;
  }
  return out;
}
const designFlags = () => ({ hasImage: !!imageDataURL && usesImage(), hasShapeImage: S.shape === 'image' && !!shapeURL });
// Export counter (functions/api/export.js): which button, the design settings
// and the refs of its pictures (above), nothing about the person.
// Not sent while developing locally.
function track(action, extra) {
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|)$/.test(location.hostname)) return;
  try {
    // taken now: the design may change while the pictures upload
    const settings = { ...S, ...extra, ...designFlags() }, pieces = layout?.pieces?.length, thumb = thumbnail();
    pictureRefs().then((refs) => {
      const body = JSON.stringify({ action, pieces, settings: { ...settings, ...refs }, thumb });
      navigator.sendBeacon('/api/export', new Blob([body], { type: 'application/json' }));
    }).catch(() => {});
  } catch { /* counting must never break an export */ }
}
// Small JPEG for the gallery (about 10-30 KB), or null: the art alone, straight
// on, without the person. Rendered off the visible view in one go, then the
// normal view is drawn again, so nothing flickers.
function thumbnail() {
  const src = renderer.domElement;
  if (!src.width || !src.height) return null;
  const W = 400, H = 300;
  const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  const people = group.children.filter((m) => m.userData.human);
  try {
    const cam = new THREE.PerspectiveCamera(35, W / H, 1, 20000);
    const tan = Math.tan((35 * Math.PI) / 360);
    const d = Math.max(artHalf / tan, artHalf / (tan * (W / H))) * 1.1;
    cam.position.set(0, -d * 0.08, d);
    cam.lookAt(0, 0, 0);
    people.forEach((m) => { m.visible = false; });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    renderer.render(scene, cam);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(src, 0, 0, W, H);
    for (const q of [0.72, 0.5, 0.35]) {
      const url = c.toDataURL('image/jpeg', q);
      if (url.length <= 45000) return url;
    }
    // a very busy design: a smaller picture rather than none
    const small = document.createElement('canvas');
    small.width = 240; small.height = 180;
    small.getContext('2d').drawImage(c, 0, 0, 240, 180);
    const url = small.toDataURL('image/jpeg', 0.5);
    if (url.length <= 45000) return url;
  } catch { /* no thumbnail then */ } finally {
    people.forEach((m) => { m.visible = true; });
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.render(scene, camera);
  }
  return null;
}

// Big JPEG renders of the finished panel for the print kit, without the person:
// straight from the front, and from the side at a low angle so the blades' depth
// shows. Same off-screen trick as thumbnail().
function renderShots() {
  const src = renderer.domElement;
  if (!src.width || !src.height) return Promise.resolve([]);
  const W = 2400, H = 1800;
  const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  const hide = group.children.filter((m) => m.userData.human || m === highlightMesh);
  const floorWas = floor.visible;
  const tan = Math.tan((35 * Math.PI) / 360);
  const d = Math.max(artHalf / tan, artHalf / (tan * (W / H))) * 1.12;
  const a = (58 * Math.PI) / 180; // side view: 58 degrees round from the front
  const views = [
    ['render_front.jpg', [0, -d * 0.04, d]],
    ['render_side.jpg', [d * 0.8 * Math.sin(a), d * 0.1, d * 0.8 * Math.cos(a)], [artHalf * 0.12, 0, 0]],
  ];
  if (glow) views.push(['render_glow.jpg', views[0][1], undefined, 0]); // the same in the dark
  const canvases = [], roomWas = roomNow;
  try {
    hide.forEach((m) => { m.visible = false; });
    floor.visible = false;
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    for (const [name, pos, look = [0, 0, 0], room = 1] of views) {
      setRoom(room);
      const cam = new THREE.PerspectiveCamera(35, W / H, 1, 20000);
      cam.position.set(...pos);
      cam.lookAt(...look); // the side view looks a bit past the centre, so the panel sits in the middle
      renderer.render(scene, cam);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      c.getContext('2d').drawImage(src, 0, 0, W, H);
      canvases.push([name, c]);
    }
  } catch (e) { console.error(e); } finally {
    hide.forEach((m) => { m.visible = true; });
    floor.visible = floorWas;
    setRoom(roomWas);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.render(scene, camera);
  }
  return Promise.all(canvases.map(([name, c]) => new Promise((res) => c.toBlob((blob) => res({ name, blob }), 'image/jpeg', 0.9))))
    .then((list) => list.filter((r) => r.blob));
}

// Saving or downloading: the blades and the wall tiles are always on, so the
// file, the kit and the preview picture all show the whole design.
function showWholeDesign() {
  setImageMode(false);
  if (S.showPieces && S.mount) return;
  S.showPieces = true;
  S.fullDetail = false; // only with blades or wall tiles alone
  S.mount = true;
  syncControls();
  regenerate(); // right away, so the picture taken next has the geometry
}

const busy = document.getElementById('busy');
document.getElementById('exportKit').onclick = async () => {
  showWholeDesign();
  const blocked = exportBlocker();
  // show the back-number warning (fresh from the check above) whether or not it blocks
  warnItems = warnItems.filter((w) => w.id !== 'numbers'); const nw = numbersWarning(layout); if (nw) warnItems.unshift(nw); renderWarnings();
  if (blocked) { alert('Print kit not exported.\n\n' + blocked); return; }
  // the open warnings: silenced plain ones stay out, a switched-off safety fix
  // stays in (its text then says what it costs)
  const plain = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/^[⛔⚠]\s*/u, '').trim(); };
  const open = warnItems.filter((w) => (w.safety || !warnOff.off.has(w.id)) && !isHiddenNotice(w));
  // shown first: OK builds the kit anyway, Cancel stops
  if (open.length && !confirm(`${pl(open.length, 'warning', 'warnings')} for this design:\n\n${open.map((w) => '• ' + plain(w.text)).join('\n\n')}\n\nOK builds the print kit anyway (the warnings go at the top of its README).`)) return;
  busy.hidden = false;
  try {
    const renders = await renderShots();
    // the warnings go into the README (the back-number one stays out: the kit
    // writes its own note on the unnumbered pieces)
    const warnings = open.filter((w) => w.id !== 'numbers').map((w) => plain(w.text));
    if (S.mount && !Wasm) warnings.push('Solid modelling library did not load: tiles and back numbers are off');
    const blob = await buildKit(Wasm, S, layout, tiles, (m) => { busy.textContent = 'Building print kit: ' + m + '…'; }, renders, warnings);
    download(blob, `wallart_${S.width}x${S.height}_${layout.pieces.length}pcs.zip`);
    track('kit');
  } catch (e) { alert(e.message); console.error(e); }
  busy.hidden = true;
};
document.getElementById('saveProject').onclick = () => {
  showWholeDesign();
  // a name is required; suggest one from the design
  let name = suggestFileName(S);
  for (;;) {
    const typed = prompt('File name for this design:', name);
    if (typed === null) return; // cancelled: nothing saved
    name = cleanFileName(typed);
    if (name) break;
    name = suggestFileName(S);
    alert('Please give the file a name.');
  }
  track('save', { fileName: name });
  const data = { ...S, image: imageDataURL, shapeImage: S.shape === 'image' ? shapeURL : null };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), name + '.json');
};
document.getElementById('loadProject').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const data = JSON.parse(await f.text());
  const { image, shapeImage, ...rest } = data;
  S = { ...structuredClone(DEFAULTS), ...withoutObsolete(rest) };
  requestFit();
  if (image) setImage(image); else { imageEl = null; imageDataURL = null; }
  if (shapeImage) setShapeImage(shapeImage);
  syncControls(); schedule();
  e.target.value = '';
};
const boardBtn = document.getElementById('toggleBoard');
const humanBtn = document.getElementById('toggleHuman');
const roomBtn = document.getElementById('toggleRoom');
function syncBoardBtn() { boardBtn.classList.toggle('active', !!S.board); humanBtn.classList.toggle('active', !!S.human); roomBtn.hidden = !lightOn(S); roomBtn.classList.toggle('active', S.roomLight >= 50); }
// the light switch: only the view changes, nothing is built again
roomBtn.onclick = () => { S.roomLight = S.roomLight >= 50 ? 0 : 100; syncControls(); syncBoardBtn(); updateURL(); };
humanBtn.onclick = () => { S.human = !S.human; syncControls(); syncBoardBtn(); schedule(); };
boardBtn.onclick = () => { S.board = !S.board; syncControls(); syncBoardBtn(); schedule(); };
document.getElementById('fitView').onclick = () => { frameCamera(true); };
// Randomize: start from the default preset (Mountain landscape) and roll every block (randomize.js). The
// blocks that are about how it is built and shown stay as they are.
const KEEP_BLOCKS = ['Material', 'View', 'Back & mounting', 'LED backlight', 'Scale figure (preview)', 'Printing'];
function keptValues() {
  const out = {};
  for (const [title, ctrls] of SECTIONS) if (KEEP_BLOCKS.includes(title)) for (const c of ctrls) if (c.k in S) out[c.k] = structuredClone(S[c.k]);
  return out;
}
function forgetImage() {
  // a photo-driven design has no photo to use any more after this
  if (S.heightPattern === 'image' || S.colorMode === 'image') { imageEl = null; imageDataURL = null; }
}
document.getElementById('randomize').onclick = () => {
  forgetImage();
  const start = { ...structuredClone(DEFAULTS), ...structuredClone(PRESETS[RANDOM_BASE]), ...keptValues() };
  S = { ...start, ...randomLook(start, PALETTES), brands: [...(S.brands || [])] };
  S.palette = fitBrands(S.palette);
  if (S.mount && S.clickMount) Object.assign(S, fitSockets(S));
  requestFit(); syncControls(); schedule();
};
// the small dice next to a block heading: roll just that block
function randomizeBlock(title) {
  forgetImage();
  S = { ...S, ...randomBlock(title, S, PALETTES) };
  if (title === 'Colour') S.palette = fitBrands(S.palette);
  if (S.mount && S.clickMount) Object.assign(S, fitSockets(S));
  if (title === 'Panel' || title === 'Wooden board (preview)') requestFit();
  syncControls(); schedule();
}
// local date and time for file names, e.g. 2026-11-26_21-12-05
function timeStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
document.getElementById('screenshot').onclick = () => { showWholeDesign(); renderer.render(scene, camera); renderer.domElement.toBlob((b) => download(b, `${suggestFileName(S)}_${timeStamp()}.png`)); track('png'); };

// ---------- Questions? (contact form, sent with the design) ----------
// The button only shows when the site has the form set up (functions/api/request.js).
const reqBtn = document.getElementById('requestPrint');
const reqDlg = document.getElementById('requestDlg');
const reqForm = document.getElementById('requestForm');
const reqMsg = document.getElementById('reqMsg');
const reqSend = document.getElementById('reqSend');
let reqSiteKey = null, reqWidget = null, reqToken = null, reqThumbURL = null;
fetch('/api/request').then((r) => (r.ok ? r.json() : null)).then((c) => {
  if (c?.enabled && c.siteKey) {
    reqSiteKey = c.siteKey;
    document.getElementById('cta').hidden = false;
    document.body.classList.add('has-cta');
  }
}).catch(() => { /* no button then */ });

let turnstileLoading = null;
function loadTurnstile() {
  turnstileLoading ||= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    sc.async = true;
    sc.onload = () => resolve(window.turnstile);
    sc.onerror = () => { turnstileLoading = null; reject(new Error('security check could not load')); };
    document.head.appendChild(sc);
  });
  return turnstileLoading;
}
function setReqMsg(text, kind) { reqMsg.textContent = text; reqMsg.className = kind || ''; }

reqBtn.onclick = async () => {
  showWholeDesign();
  reqThumbURL = thumbnail();
  const img = document.getElementById('reqThumb');
  img.hidden = !reqThumbURL;
  if (reqThumbURL) img.src = reqThumbURL;
  const n = Math.max(1, Math.min(6, S.colorCount || 1));
  const colours = S.palette.slice(0, n).map((c) => `<i style="display:inline-block;width:11px;height:11px;border-radius:3px;vertical-align:-1px;background:${swatchBg(c)}" title="${filamentFor(c)?.name || c}"></i>`).join(' ');
  document.getElementById('reqSummary').innerHTML = `
    <b>${S.width} × ${S.height} mm</b><br>
    ${lastStats.pieces} pieces · about ${fmtGrams(lastStats.grams)}<br>
    ${colours}${S.board ? ` · ${WOODS[S.wood]?.name || S.wood} board` : ''}
    ${designFlags().hasImage || designFlags().hasShapeImage ? '<br>Your picture is sent with the design.' : ''}`;
  setReqMsg('');
  reqSend.disabled = false;
  reqDlg.showModal();
  try {
    const ts = await loadTurnstile();
    if (reqWidget === null) {
      reqWidget = ts.render('#turnstile', {
        sitekey: reqSiteKey, action: 'print-request', appearance: 'interaction-only',
        callback: (t) => { reqToken = t; },
        'expired-callback': () => { reqToken = null; },
        'error-callback': () => { reqToken = null; },
      });
    } else { ts.reset(reqWidget); reqToken = null; }
  } catch (e) { setReqMsg('The security check could not load. Please check your connection and try again.', 'err'); }
};
document.getElementById('reqCancel').onclick = () => reqDlg.close();

reqForm.onsubmit = async (e) => {
  e.preventDefault();
  const f = reqForm.elements;
  if (!f.name.value.trim()) return setReqMsg('Please enter your name.', 'err');
  if (!f.email.checkValidity() || !f.email.value.trim()) return setReqMsg('Please enter a valid email address.', 'err');
  if (!f.consent.checked) return setReqMsg('Please tick the box so we may contact you.', 'err');
  if (!reqToken) return setReqMsg('Please wait a moment for the security check, then send again.', 'err');
  reqSend.disabled = true;
  setReqMsg('Sending…');
  try {
    const refs = await pictureRefs();
    const r = await fetch('/api/request', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: f.name.value, email: f.email.value, place: f.place.value, message: f.message.value,
        website: f.website.value, consent: true, turnstile: reqToken,
        pieces: lastStats.pieces, grams: lastStats.grams,
        settings: { ...S, ...designFlags(), ...refs, priceEstimate: lastPrice ? `${formatPrice(lastPrice.low)} – ${formatPrice(lastPrice.high)}` : undefined },
        thumb: reqThumbURL,
      }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.ok) throw new Error(out.error || 'Sending failed (' + r.status + ').');
    setReqMsg('Thank you! Your message is on its way. We will reply by email soon.', 'ok');
    reqForm.reset();
    setTimeout(() => { if (reqDlg.open) reqDlg.close(); }, 3500);
  } catch (err) {
    setReqMsg(err.message, 'err');
    reqSend.disabled = false;
  } finally {
    // tokens are single-use
    reqToken = null;
    try { window.turnstile?.reset(reqWidget); } catch { /* ignore */ }
  }
};

// ---------- the design in the URL (share a link; Back / Forward = undo / redo) ----------
// #v=1&width=650&palette=203a35-527166-…&brands=bambu-esun: only what differs
// from DEFAULTS. A picture goes in as a ref (shapePic, pic): a built-in preset's
// picture by its path (always), an uploaded one by its stored ref once Share (or
// an export) has stored it; the link then loads it from /api/picture.
// Show blades and Wall tiles are preview views, so they never go in.
const URL_SKIP = ['image', 'mount', 'showPieces', 'fullDetail', 'shapePic', 'pic'];
const isHex = (s) => /^#[0-9a-f]{6}$/i.test(s);
function designHash(s) {
  const p = new URLSearchParams({ v: '1' });
  for (const k of new Set([...Object.keys(DEFAULTS), ...Object.keys(s)])) {
    const v = s[k];
    if (URL_SKIP.includes(k) || v === undefined || JSON.stringify(v) === JSON.stringify(DEFAULTS[k])) continue;
    if (Array.isArray(v)) p.set(k, v.map((x) => String(x).replace(/^#/, '')).join('-'));
    else if (typeof v === 'boolean') p.set(k, v ? '1' : '0');
    else if (typeof v === 'number' || typeof v === 'string') p.set(k, isHex(v) ? v.slice(1) : String(v));
  }
  if (s.shape === 'image' && shapeURL) {
    const ref = PRESET_PIC.test(shapeURL) ? shapeURL : knownRefs.get(shapeURL);
    if (ref) p.set('shapePic', ref);
  }
  if (imageDataURL && (s.heightPattern === 'image' || s.colorMode === 'image') && knownRefs.has(imageDataURL)) p.set('pic', knownRefs.get(imageDataURL));
  return '#' + p.toString();
}
// null when the hash holds no design
function designFromHash(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.has('v')) return null;
  const out = {};
  for (const [k, raw] of p) {
    if (k === 'v' || URL_SKIP.includes(k)) continue;
    const d = DEFAULTS[k];
    if (Array.isArray(d)) {
      const items = raw ? raw.split('-') : [];
      out[k] = k === 'palette' ? items.filter((h) => /^[0-9a-f]{6}$/i.test(h)).map((h) => '#' + h.toLowerCase()) : items;
      if (k === 'palette') while (out[k].length < d.length) out[k].push(d[out[k].length]);
    } else if (typeof d === 'boolean') out[k] = raw === '1' || raw === 'true';
    else if (typeof d === 'number') { const n = Number(raw); if (Number.isFinite(n)) out[k] = n; }
    else if (typeof d === 'string') out[k] = isHex(d) ? '#' + raw : raw;
    else if (d === undefined) out[k] = raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : raw; // e.g. removed settings
  }
  // URLs postdate the separate lean centre: a missing one is the default, not the surface centre
  return { ...structuredClone(DEFAULTS), ...withoutObsolete({ dirCenterX: DEFAULTS.dirCenterX, dirCenterY: DEFAULTS.dirCenterY, ...out }) };
}
// The pictures a link names (see designHash): loaded, then taken as the
// design's own (its size and colours stay as in the link)
async function picturesFromHash(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const urlOf = async (ref) => {
    if (PRESET_PIC.test(ref)) return ref;
    if (!/^[0-9a-f]{64}$/.test(ref)) return null;
    for (const [url, r] of knownRefs) if (r === ref) return url;
    const res = await fetch('/api/picture?ref=' + ref);
    if (!res.ok) throw new Error('picture ' + res.status);
    const blob = await res.blob();
    const url = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });
    knownRefs.set(url, ref);
    return url;
  };
  let lost = false;
  const shapeRef = p.get('shapePic'), picRef = p.get('pic');
  if (shapeRef && S.shape === 'image') {
    try { const u = await urlOf(shapeRef); if (u && u !== shapeURL) await setShapeImage(u); } catch (e) { console.warn(e); lost = true; }
  }
  if (picRef) {
    try { const u = await urlOf(picRef); if (u && u !== imageDataURL) await setImage(u); } catch (e) { console.warn(e); lost = true; }
  }
  if (lost) alert('The picture of this design could not be loaded (no connection, or it is no longer stored).');
}
// While a slider is dragged or a number typed, the same history entry is
// rewritten; the next finished action (change event, click) starts a new one.
let urlEntryOpen = false, urlTimer = 0;
// Back / forward buttons (the installed app has no browser buttons). Each entry
// carries its position, so the buttons know whether there is a step back or forward.
let histPos = history.state?.i ?? 0, histMax = histPos;
try { histMax = Math.max(histPos, Number(sessionStorage.getItem('wallart-histMax')) || 0); } catch {}
const histBack = document.getElementById('histBack'), histFwd = document.getElementById('histFwd');
function syncHistBtns() {
  histBack.disabled = histPos <= 0;
  histFwd.hidden = histPos >= histMax;
  try { sessionStorage.setItem('wallart-histMax', String(histMax)); } catch {}
}
histBack.onclick = () => { if (histPos > 0) history.back(); };
histFwd.onclick = () => { if (histPos < histMax) history.forward(); };
function writeURL() {
  clearTimeout(urlTimer); urlTimer = 0;
  const hash = designHash(S);
  if (hash === location.hash) return;
  if (urlEntryOpen) history.replaceState({ i: histPos }, '', hash);
  else { histPos++; histMax = histPos; history.pushState({ i: histPos }, '', hash); syncHistBtns(); } // a new step drops the old forward ones
  urlEntryOpen = true;
}
function updateURL() { if (!urlTimer) urlTimer = setTimeout(writeURL, 250); } // browsers limit history calls
function closeURLEntry() { if (urlTimer) writeURL(); urlEntryOpen = false; }
// capture phase: runs before the control's own handler, so the finished drag lands in its own entry
document.addEventListener('change', closeURLEntry, true);
document.addEventListener('click', closeURLEntry, true);
const FIT_KEYS = ['width', 'height', 'shape', 'boardMargin', 'boardShape', 'humanHeight', 'hangHeight'];
window.addEventListener('popstate', () => {
  histPos = history.state?.i ?? 0; syncHistBtns();
  const d = designFromHash(location.hash);
  if (!d) return;
  clearTimeout(urlTimer); urlTimer = 0; urlEntryOpen = false;
  if (FIT_KEYS.some((k) => S[k] !== d[k])) requestFit();
  d.mount = S.mount; d.showPieces = S.showPieces; d.fullDetail = S.fullDetail; // the preview views stay as they are
  S = d;
  syncControls(); syncBoardBtn(); schedule();
  clearTimeout(urlTimer); urlTimer = 0; // this entry already holds the design
  picturesFromHash(location.hash);
});
// "Share" over the view: copies the link to this design
// (with the design's pictures: stored first, so the link can name them)
async function copyLink(btn) {
  const label = btn.textContent;
  const flags = designFlags();
  let refs = {};
  if (flags.hasImage || flags.hasShapeImage) { btn.textContent = 'Preparing link…'; refs = await pictureRefs(); }
  const missing = (flags.hasImage && !refs.imageRef) || (flags.hasShapeImage && !refs.shapeImageRef);
  writeURL();
  try {
    await navigator.clipboard.writeText(location.href);
    btn.textContent = missing ? 'Copied (without picture)' : 'Copied!';
  } catch { btn.textContent = label; prompt('Copy this link:', location.href); }
  setTimeout(() => { btn.textContent = label; }, 1500);
}
const shareBtn = document.getElementById('shareLink');
shareBtn.onclick = () => copyLink(shareBtn);

// autosave settings for this browser (image excluded)
setInterval(() => { try { localStorage.setItem('wallart', JSON.stringify({ ...S, mount: true, showPieces: true, fullDetail: false })); } catch {} }, 2000);
// First visit: start from the Autumn circles preset. Later visits: the autosaved design.
const START_PRESET = 'Big Autumn circle';
const RANDOM_BASE = 'Mountain landscape'; // what Randomize starts from
let saved = null;
try { saved = JSON.parse(localStorage.getItem('wallart') || 'null'); } catch {}
S = saved ? { ...S, ...withoutObsolete(saved) } : { ...structuredClone(DEFAULTS), ...structuredClone(PRESETS[START_PRESET]) };
// A design in the URL (shared link, reload) wins over the autosaved one
const fromURL = designFromHash(location.hash);
if (fromURL) S = fromURL;
// Opened from the gallery: show that design once
try {
  const open = JSON.parse(localStorage.getItem('wallart-open') || 'null');
  localStorage.removeItem('wallart-open');
  if (open && typeof open === 'object') {
    const { image, shapeImage, ...rest } = open;
    openPictures = { image, shapeImage, missing: [] };
    // exported before pictures were kept: the next picture picked is taken as this design's own
    if (rest.hasImage && !image && (rest.heightPattern === 'image' || rest.colorMode === 'image')) openPictures.missing.push('image');
    if (rest.shape === 'image' && !shapeImage) openPictures.missing.push('shapeImage');
    S = { ...structuredClone(DEFAULTS), ...withoutObsolete(rest) };
  }
} catch {}
// Phones: start without the scale figure so the art fills the small view
// (the Human button brings it back)
if (!fromURL && window.matchMedia('(max-width: 760px)').matches) S.human = false;

buildControls();
try { Wasm = await loadManifold(); } catch (e) { console.warn('manifold-3d failed to load', e); }
regenerate();
frameCamera(true);
if (openPictures) {
  if (openPictures.image) setImage(openPictures.image);
  if (openPictures.shapeImage) setShapeImage(openPictures.shapeImage);
  missingPictures = new Set(openPictures.missing);
  if (missingPictures.size) {
    setTimeout(() => alert('This design was saved without its picture.\n\nPick the same picture again (' +
      [...missingPictures].map((k) => (k === 'image' ? '"Image"' : '"Shape image"')).join(' and ') +
      ') and the design is rebuilt as it was: its size and colours stay as saved.'), 300);
  }
}
if (fromURL) await picturesFromHash(location.hash);
history.replaceState({ i: histPos }, '', designHash(S));
syncHistBtns();

// Some phones (installed app) report a taller screen than they show, which pushed the
// bottom bar off screen: cap the page at the height the window really has.
function fitPageHeight() {
  const html = document.documentElement;
  html.style.removeProperty('height');
  if (html.getBoundingClientRect().height > innerHeight + 1) html.style.setProperty('height', innerHeight + 'px', 'important');
}
fitPageHeight();
addEventListener('resize', fitPageHeight);
window.visualViewport?.addEventListener('resize', fitPageHeight);

// Installable app: the service worker keeps the app and its libraries for offline use
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker not registered', e));
}
