// Rough price of a finished, shipped panel, shown next to "Request this print".
// Only a guide for the customer: the real quote goes out by email.
// All rates are here, change them to match your costs.
export const PRICING = {
  currency: '€',
  hourlyRate: 85,         // your working time
  // working time
  setupMinutes: 60,       // file prep, checks, service
  minutesPerPlate: 10,    // start a plate, clear it, sort the pieces
  minutesPerPiece: 1.5,   // clean, sort, click a piece onto its tile / board, check it
  boardMinutes: 40,       // cut, finish and mount the wooden board
  packMinutes: 30,        // packing: a base time...
  packMinutesPerKg: 15,   // ...plus this per kg of print (big panels need a big, careful box)
  // Who prints the pieces:
  //   'own'  your printer (its time is the real limit, a big panel keeps it busy for weeks)
  //   'farm' a print farm prints the plates of the kit and ships them to you
  //   'auto' your printer for small panels, the farm when yours would be busy
  //          longer than farmAboveHours
  printing: 'own',
  farmAboveHours: 120,
  // own printer
  gramsPerHour: 13,       // print speed for these small, detailed pieces
  printerPerHour: 9,      // per printer hour: wear, upkeep, watching it, jobs it cannot run meanwhile
  filamentPerKg: 30,      // silk / special filaments, incl. waste
  wastage: 1.15,          // purge, failed prints
  // print farm (bulk FDM, by the plate; get a real quote and put its numbers here)
  farmPerGram: 0.18,      // printing incl. filament, per gram (bulk farms: about 0.10 - 0.20)
  farmMinOrder: 40,       // minimum order value
  farmShipping: 20,       // plates shipped from the farm to you
  farmOrderMinutes: 30,   // export the plates, order, check the delivery
  farmMinutesPerPlate: 4, // unpack a plate and sort its pieces (instead of minutesPerPlate)
  farmLeadDays: 7,        // order to delivery at your place
  // production time shown to the customer
  printers: 1,
  printHoursPerDay: 12,   // on average: plate changes, failed prints, nights, maintenance
  extraWeeks: 1,          // assembly, packing, the queue
  // wooden board material, per square metre (min. 1 small board)
  boardPerM2: 45,
  boardMin: 12,
  // shipping by the longest side of the package, plus per kg of print
  shipping: [[400, 18], [700, 35], [1000, 55], [Infinity, 80]],
  shippingPerKg: 4,
  // shown as a range around the estimate
  rangeLow: 0.9,
  rangeHigh: 1.15,
};

// { low, high, total, hours, weeks, printing, parts } in PRICING.currency.
// printing: 'own' or 'farm', what this estimate assumes (P.printing 'auto' picks one).
export function estimatePrice(s, { grams, plates, pieces }, P = PRICING) {
  const m = s.board ? s.boardMargin || 0 : 0;
  const w = s.width + 2 * m, h = s.height + 2 * m;
  const kg = grams / 1000;
  const printHours = grams / P.gramsPerHour + (plates * 10) / 60; // on your own printer
  const printing = P.printing === 'auto' ? (printHours > P.farmAboveHours ? 'farm' : 'own') : P.printing === 'farm' ? 'farm' : 'own';
  const farm = printing === 'farm';
  const workHours = (P.setupMinutes + (farm ? P.farmOrderMinutes + plates * P.farmMinutesPerPlate : plates * P.minutesPerPlate)
    + pieces * P.minutesPerPiece + (s.board ? P.boardMinutes : 0) + P.packMinutes + kg * P.packMinutesPerKg) / 60;
  const parts = {
    work: workHours * P.hourlyRate,
    ...(farm
      ? { farm: Math.max(P.farmMinOrder, grams * P.farmPerGram) + P.farmShipping }
      : { printer: printHours * P.printerPerHour, filament: kg * P.filamentPerKg * P.wastage }),
    board: s.board ? Math.max(P.boardMin, (w / 1000) * (h / 1000) * P.boardPerM2) : 0,
    shipping: P.shipping.find(([len]) => Math.max(w, h) + 60 <= len)[1] + kg * P.shippingPerKg,
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const step = total < 300 ? 5 : total < 2000 ? 10 : 50;
  const round = (v) => Math.round(v / step) * step;
  const printWeeks = farm ? P.farmLeadDays / 7 : printHours / (P.printers * P.printHoursPerDay) / 7;
  const weeks = Math.max(1, Math.ceil(printWeeks + P.extraWeeks));
  return { low: round(total * P.rangeLow), high: round(total * P.rangeHigh), total, hours: printHours, workHours, weeks, printing, parts };
}

export function formatPrice(n, P = PRICING) {
  return P.currency + n.toLocaleString('en-US');
}
