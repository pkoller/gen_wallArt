// Rough price of a finished, shipped panel, shown next to "Request this print".
// Only a guide for the customer: the real quote goes out by email.
// All rates are here, change them to match your costs.
export const PRICING = {
  currency: '€',
  hourlyRate: 85,         // your working time
  // working time
  setupMinutes: 60,       // file prep, checks, service, packing
  minutesPerPlate: 10,    // start a plate, clear it, sort the pieces
  minutesPerPiece: 0.75,  // click a piece onto its tile / board, check it
  boardMinutes: 40,       // cut, finish and mount the wooden board
  // printer
  gramsPerHour: 15,       // print speed for these small, detailed pieces
  machinePerHour: 0.8,    // electricity, wear, nozzles
  filamentPerKg: 30,      // silk / special filaments, incl. waste
  wastage: 1.15,          // purge, failed prints
  // wooden board material, per square metre (min. 1 small board)
  boardPerM2: 45,
  boardMin: 12,
  // shipping by the longest side of the package
  shipping: [[400, 18], [700, 30], [1000, 45], [Infinity, 70]],
  // shown as a range around the estimate
  rangeLow: 0.85,
  rangeHigh: 1.2,
};

// { low, high, total, hours, parts } in PRICING.currency
export function estimatePrice(s, { grams, plates, pieces }, P = PRICING) {
  const m = s.board ? s.boardMargin || 0 : 0;
  const w = s.width + 2 * m, h = s.height + 2 * m;
  const printHours = grams / P.gramsPerHour + (plates * 10) / 60;
  const workHours = (P.setupMinutes + plates * P.minutesPerPlate + pieces * P.minutesPerPiece + (s.board ? P.boardMinutes : 0)) / 60;
  const parts = {
    work: workHours * P.hourlyRate,
    printer: printHours * P.machinePerHour,
    filament: (grams / 1000) * P.filamentPerKg * P.wastage,
    board: s.board ? Math.max(P.boardMin, (w / 1000) * (h / 1000) * P.boardPerM2) : 0,
    shipping: P.shipping.find(([len]) => Math.max(w, h) + 60 <= len)[1],
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const step = total < 300 ? 5 : 10;
  const round = (v) => Math.round(v / step) * step;
  return { low: round(total * P.rangeLow), high: round(total * P.rangeHigh), total, hours: printHours, parts };
}

export function formatPrice(n, P = PRICING) {
  return P.currency + n.toLocaleString('en-US');
}
