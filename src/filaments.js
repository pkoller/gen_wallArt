// Real filaments on the shelf. A palette colour that matches one of these is
// that filament: the preview gives it the right finish (silk shine,
// translucency) and the print kit names it.
// finish: 'matte' | 'silk' | 'translucent'
export const FILAMENTS = [
  { name: 'Transparent orange', short: 'orange', hex: '#ff7418', finish: 'translucent' },
  { name: 'Eryone Silk Gold', short: 'gold', hex: '#d9a440', finish: 'silk' },
  { name: 'Eryone Silk Copper', short: 'copper', hex: '#b5643a', finish: 'silk' },
  // coextruded: two colours side by side in one strand (Seide zweifarbig)
  { name: 'Silk dual blue/red', short: 'blue_red', hex: '#6a3aa0', finish: 'silk', dual: ['#2456d6', '#c8202c'] },
  { name: 'Silk dual blue/black', short: 'blue_black', hex: '#1c2c5c', finish: 'silk', dual: ['#2456d6', '#141418'] },
];

export function filamentFor(hex) {
  const h = String(hex || '').toLowerCase();
  return FILAMENTS.find((f) => f.hex === h) || null;
}

// "colour 2 (#d9a440)" -> "colour 2 (Eryone Silk Gold, #d9a440)"
export function colourLabel(hex) {
  const f = filamentFor(hex);
  return f ? `${f.name}, ${hex}` : hex;
}
