// What players can put on their tabla: [Spanish, English, drawing in a 100 x 100 box, sits at a natural angle]
const coin = (rim, face, ink, text, ridged) => `<circle cx="53" cy="56" r="40" fill="#2a1230" opacity=".35"/><circle cx="50" cy="50" r="40" fill="${rim}"${ridged ? ` stroke="${ink}" stroke-width="3" stroke-dasharray="2 3"` : ''}/><circle cx="50" cy="50" r="32" fill="${face}"/><path d="M27 42A25 25 0 0 1 50 24" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".6"/><text x="50" y="61" text-anchor="middle" font-family="Bowlby One,Impact,sans-serif" font-size="${text.length > 2 ? 23 : 28}" fill="${ink}">${text}</text>`;
export const MARKERS = {
  bean: ['Frijol', 'Bean', '<ellipse cx="53" cy="56" rx="41" ry="30" fill="#2a1230" opacity=".35"/><path d="M12 48C10 22 40 14 62 20C86 26 96 48 86 66C78 82 62 76 52 72C36 66 14 74 12 48Z" fill="#7c2d1c" stroke="#fff6e0" stroke-width="4"/><path d="M24 40Q34 28 52 29" fill="none" stroke="#d98a5f" stroke-width="7" stroke-linecap="round"/><ellipse cx="58" cy="68" rx="8" ry="3" fill="#fff6e0" opacity=".8"/>', true],
  corn: ['Maíz', 'Corn', '<path d="M53 14C84 26 94 56 84 80Q56 100 24 80C14 56 24 26 53 14Z" fill="#2a1230" opacity=".35"/><path d="M50 8C80 20 90 50 80 74Q52 94 20 74C10 50 20 20 50 8Z" fill="#ffc21a" stroke="#8a4b2a" stroke-width="4"/><path d="M50 40C62 46 66 62 62 78Q50 84 38 78C34 62 38 46 50 40Z" fill="#fff6e0"/><path d="M28 48Q32 30 46 22" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".7"/>', true],
  penny: ['Penny', 'Penny', coin('#a8552b', '#c9713d', '#5a2510', '1¢'), true],
  nickel: ['Nickel', 'Nickel', coin('#8f959c', '#c3c8cd', '#3d434a', '5¢'), true],
  dime: ['Dime', 'Dime', `<g transform="translate(9 9) scale(.82)">${coin('#a9b0b7', '#dfe3e7', '#4a5159', '10¢', true)}</g>`, true],
  peso: ['Moneda mexicana', 'Mexican coin', coin('#d9a520', '#d5dade', '#4a3a08', '$10'), true],
  x: ['X roja', 'Red X', '<path d="M20 20L80 80M80 20L20 80" stroke="#fff6e0" stroke-width="27" stroke-linecap="round"/><path d="M20 20L80 80M80 20L20 80" stroke="#d7263d" stroke-width="17" stroke-linecap="round"/>', false],
  arrow: ['Flecha verde', 'Green arrow', '<path d="M36 8H64V46H86L50 92L14 46H36Z" fill="#1fa35c" stroke="#fff6e0" stroke-width="6" stroke-linejoin="round"/>', false]
};
export const markerSvg = (id, i = 0) => { const m = MARKERS[id] || MARKERS.bean; return `<svg viewBox="0 0 100 100" aria-hidden="true"${m[3] ? ` style="transform:rotate(${i * 47 % 60 - 30}deg)"` : ''}>${m[2]}</svg>`; };
