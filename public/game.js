// Game rules shared by the server and the browser.
// tablaFor() must not change: the numbers match the printed tablas in the PDF.
export const DECK = 54;
export const SPEEDS = [5, 7, 10, 14];
export const RULES = ['Línea', 'Esquinas o centro', 'Cualquiera', 'Tabla llena'];
export const RULE_HELP = [
  'Cuatro seguidas: horizontal, vertical o diagonal.',
  'Las cuatro esquinas o las cuatro del centro.',
  'Una línea, las cuatro esquinas o las cuatro del centro.',
  'Las 16 cartas de la tabla.'
];
// Points for winning with each rule, plus 1 for every other player in the game.
export const WIN_POINTS = [5, 4, 3, 10];
export const PLAY_POINTS = 1;
export const FALSE_CLAIM = -1;
export const MAX_FALSE = 3;

const rng = s => () => {
  s = s + 0x6D2B79F5 | 0;
  let t = Math.imul(s ^ s >>> 15, 1 | s);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
};
export const shuffle = seed => {
  const f = rng(seed), a = Array.from({ length: DECK }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) { const j = f() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
export const tablaFor = id => shuffle(id * 7919 + 5).slice(0, 16);
export const pad = n => String(n).padStart(4, '0');

const all = [...Array(16).keys()];
const LINES = [0, 1, 2, 3].flatMap(i => [[0, 1, 2, 3].map(j => i * 4 + j), [0, 1, 2, 3].map(j => j * 4 + i)])
  .concat([[0, 5, 10, 15], [3, 6, 9, 12]]);
const SQUARES = [[0, 3, 12, 15], [5, 6, 9, 10]];
const PATTERNS = [LINES, SQUARES, [...LINES, ...SQUARES], [all]];

// Returns the winning cells, or null.
export const winningCells = (on, rule) => PATTERNS[rule].find(p => p.every(i => on[i])) || null;

// How many marks a tabla still needs to win.
export const missing = (on, rule) => Math.min(...PATTERNS[rule].map(p => p.filter(i => !on[i]).length));

// How many called cards it took for a tabla to win, or 0 if it has not won yet.
export const wonAt = (tabla, called, rule) => {
  const t = tablaFor(tabla), seen = new Set();
  for (let k = 0; k < called.length; k++) {
    seen.add(called[k]);
    if (winningCells(t.map(x => seen.has(x)), rule)) return k + 1;
  }
  return 0;
};
