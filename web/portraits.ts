/**
 * Head-on drawings of each character's head, for the face tiles on character select
 * (web/charselect.ts). Flat cartoon SVG on a 100 x 100 canvas; the tile supplies the background.
 * Lil Shawty and Levon are stand-ins until there are pictures to draw them from.
 */
const INK = '#1b2340';
const P = (d: string, fill: string, sw = 2.5) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
const E = (x: number, y: number, rx: number, ry: number, fill: string, sw = 2.5) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${INK}" stroke-width="${sw}"/>`;
const C = (x: number, y: number, r: number, fill: string, sw = 2.5) => E(x, y, r, r, fill, sw);
const L = (d: string, color = INK, w = 3) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** A shape and its mirror image on the other side. */
const both = (s: string) => `${s}<g transform="matrix(-1 0 0 1 100 0)">${s}</g>`;
const eyes = (y: number, iris: string, dx = 12, rx = 5, ry = 7) => both(E(50 - dx, y, rx, ry, '#fff', 2) + E(50 - dx + 1, y + 1, rx * 0.6, ry * 0.65, iris, 0) + C(50 - dx + 2, y - 2, 1.4, '#fff', 0));
const head = (skin: string, rx = 28, ry = 30, y = 56) => E(50, y, rx, ry, skin);
const ears = (skin: string, y = 56, dx = 29) => both(C(50 - dx, y, 7, skin));
const pointed = (skin: string) => both(P('M26 50 L4 40 L25 66 Z', skin));
const smile = (y: number, w = 10) => L(`M${50 - w} ${y} Q50 ${y + 7} ${50 + w} ${y}`);
const cap = (color: string, letter: string, ink: string) =>
  P('M18 44 Q16 8 50 8 Q84 8 82 44 Q50 30 18 44 Z', color) + C(50, 23, 10, '#fff') + `<text x="50" y="28.5" font-size="15" font-weight="900" text-anchor="middle" font-family="Arial, sans-serif" fill="${ink}">${letter}</text>`;
const crown = (y: number, color: string, gem: string) => P(`M34 ${y} L31 ${y - 18} L42 ${y - 9} L50 ${y - 21} L58 ${y - 9} L69 ${y - 18} L66 ${y} Z`, color) + C(50, y - 5, 3.5, gem, 1.5);
const horns = P('M24 40 Q4 34 10 12 Q18 28 34 30 Z', '#f6ecd0') + `<g transform="matrix(-1 0 0 1 100 0)">${P('M24 40 Q4 34 10 12 Q18 28 34 30 Z', '#f6ecd0')}</g>`;

function plumber(color: string, letter: string, skin: string, stache: string) {
  return ears(skin, 57) + head(skin, 28, 28) + cap(color, letter, color) + eyes(49, '#2b6fe8', 9, 4.5, 7) + P('M24 68 Q30 58 40 66 Q50 58 60 66 Q70 58 76 68 Q68 80 58 74 Q50 82 42 74 Q32 80 24 68 Z', stache) + E(50, 61, 9, 7.5, skin);
}
const gown = (hair: string, iris: string, gem: string) =>
  P('M18 50 Q14 14 50 14 Q86 14 82 50 L90 90 Q74 96 70 78 L30 78 Q26 96 10 90 Z', hair) + head('#ffd9b8', 23, 27, 57) + P('M27 48 Q34 22 62 30 Q70 34 74 50 Q56 36 27 48 Z', hair) + eyes(57, iris, 10) + smile(73, 6) + crown(29, '#ffd23a', gem) + both(C(27, 68, 3.5, gem, 1.5));

const DRAWINGS: Record<string, () => string> = {
  human: () => ears('#f2c49b') + head('#f2c49b') + P('M22 52 Q18 22 50 22 Q82 22 78 52 Q68 36 50 37 Q32 36 22 52 Z', '#6b4326') + eyes(55, '#3a2a1a') + smile(72),
  'lil-shawty': () => ears('#e8b48c') + head('#e8b48c') + P('M20 54 Q16 18 50 20 Q84 18 80 54 Q70 34 50 36 Q30 34 20 54 Z', '#2a1c14') + eyes(55, '#3a2a1a') + smile(72),
  levon: () => ears('#c68a5e') + head('#c68a5e') + P('M23 48 Q24 24 50 24 Q76 24 77 48 Q66 38 50 38 Q34 38 23 48 Z', '#1d1410') + eyes(55, '#3a2a1a') + smile(72),
  mario: () => plumber('#e52521', 'M', '#ffcc99', '#3b2314'),
  luigi: () => plumber('#27a843', 'L', '#ffcc99', '#3b2314'),
  wario: () => both(P('M22 52 L6 40 L24 68 Z', '#f0b48a')) + head('#f0b48a', 29, 28) + cap('#ffd21f', 'W', '#7b2fb0') + eyes(48, '#3a7a2a', 10, 4.5, 6) + P('M12 62 L32 66 L50 60 L68 66 L88 62 L72 76 L60 72 L50 78 L40 72 L28 76 Z', '#2a1c14') + E(50, 60, 11, 9, '#e98a94') + L('M38 82 Q50 87 62 82'),
  peach: () => gown('#ffd84a', '#2b6fe8', '#2b8fe8'),
  daisy: () => gown('#b4561c', '#2b8f6a', '#2fc06a'),
  zelda: () => pointed('#ffd9b8') + gown('#8a5a2c', '#2b6fe8', '#4a8cff'),
  yoshi: () => both(E(37, 27, 12, 17, '#fff') + E(39, 30, 4, 8, INK, 0)) + P('M14 62 Q14 40 50 40 Q86 40 86 62 Q86 90 50 90 Q14 90 14 62 Z', '#4cc43c') + E(50, 74, 30, 14, '#fff') + both(E(38, 53, 3, 4, INK, 0)) + smile(75, 18),
  'donkey-kong': () => ears('#e8b98a', 52, 34) + P('M16 58 Q10 26 40 20 L48 6 L54 16 L64 10 L62 22 Q90 30 84 60 Q86 90 50 92 Q14 90 16 58 Z', '#6e3f1f') + P('M28 50 Q30 34 50 44 Q70 34 72 50 Q70 56 74 66 Q78 86 50 86 Q22 86 26 66 Q30 56 28 50 Z', '#e8b98a') + eyes(48, INK, 9, 4, 5) + both(E(44, 62, 2.5, 3.5, INK, 0)) + P('M34 72 Q50 84 66 72 Q50 76 34 72 Z', '#7a2a20'),
  'diddy-kong': () => ears('#f0c497', 58, 34) + head('#7a4522', 29, 29, 58) + P('M28 56 Q30 40 50 50 Q70 40 72 56 Q80 86 50 86 Q20 86 28 56 Z', '#f0c497') + P('M20 40 Q22 10 50 10 Q78 10 80 40 Q50 28 20 40 Z', '#e52521') + C(50, 22, 7, '#ffd21f') + eyes(52, INK, 9, 4, 6) + E(50, 64, 5, 3.5, INK, 0) + P('M36 72 Q50 86 64 72 Z', '#fff'),
  bowser: () => horns + head('#f2b134', 33, 29, 56) + P('M28 30 L36 10 L42 24 L50 6 L58 24 L64 10 L72 30 Q50 22 28 30 Z', '#e8501c') + both(L('M24 40 L45 48', '#e8501c', 7)) + eyes(52, '#c4281c', 11, 5, 5) + E(50, 74, 27, 16, '#ffe2a0') + both(E(42, 66, 3, 3.5, INK, 0)) + L('M28 76 Q50 88 72 76') + both(P('M33 78 L37 88 L41 81 Z', '#fff', 1.5)),
  'bowser-jr': () => horns + head('#f2c04a', 30, 29) + P('M36 30 L40 12 L48 22 L56 8 L60 24 L68 18 L64 32 Z', '#e8501c') + eyes(50, '#c4281c', 11, 6, 8) + P('M18 66 Q50 56 82 66 Q78 92 50 92 Q22 92 18 66 Z', '#fff') + L('M28 72 Q34 68 40 74 Q50 66 60 74 Q66 68 72 72 M34 80 Q50 90 66 80', '#5a5a66', 3),
  'king-k-rool': () => P('M14 62 Q12 30 50 30 Q88 30 86 62 Q92 92 50 92 Q8 92 14 62 Z', '#5a9e3a') + crown(34, '#ffd23a', '#e52521') + C(36, 49, 11, '#ffe14a') + C(37, 50, 3.5, INK, 0) + C(64, 49, 6, '#fff') + C(64, 50, 2.5, INK, 0) + E(50, 74, 34, 14, '#e6d39a') + L('M20 74 L80 74') + both(P('M26 74 L30 83 L34 74 Z', '#fff', 1.5) + P('M40 74 L43 66 L46 74 Z', '#fff', 1.5)),
  sonic: () => P('M50 10 L68 20 L92 16 L82 34 L98 48 L80 56 L90 80 L68 72 L50 90 L32 72 L10 80 L20 56 L2 48 L18 34 L8 16 L32 20 Z', '#1f5fd8') + both(P('M24 30 L20 12 L38 24 Z', '#f2c49b')) + E(50, 68, 24, 19, '#f2c49b') + E(50, 48, 23, 15, '#fff') + both(E(42, 49, 4.5, 8, '#22a04a', 1.5) + E(43, 50, 2.2, 4.5, INK, 0)) + E(50, 62, 6, 4.5, INK, 0) + L('M40 74 Q52 82 64 72'),
  'king-dedede': () => head('#2f6fd8', 33, 32, 56) + P('M22 40 Q22 2 62 12 Q82 18 78 40 Q50 28 22 40 Z', '#d8262c') + C(72, 14, 8, '#fff') + P('M20 40 Q50 28 80 40 L78 46 Q50 36 22 46 Z', '#ffd21f') + E(50, 64, 25, 23, '#fff') + eyes(54, '#2b4fd8', 9, 4, 8) + both(L('M31 42 L46 46', INK, 4)) + P('M26 70 Q50 56 74 70 Q68 90 50 90 Q32 90 26 70 Z', '#ffc21a') + L('M28 72 Q50 80 72 72'),
  kirby: () => C(50, 54, 38, '#ffaacb') + both(E(39, 46, 5.5, 13, INK, 0) + E(39, 40, 3, 5.5, '#fff', 0) + E(40, 54, 3.5, 3.5, '#2b5bd7', 0) + E(27, 62, 7, 4, '#f4609a', 0)) + P('M43 64 Q50 78 57 64 Z', '#c4283c'),
  'meta-knight': () => C(50, 54, 37, '#232a6b') + P('M16 46 Q26 22 50 20 Q74 22 84 46 Q80 74 50 90 Q20 74 16 46 Z', '#c9d2dc') + P('M20 50 Q36 36 50 52 Q64 36 80 50 Q70 66 50 62 Q30 66 20 50 Z', '#10122a') + both(E(36, 52, 7, 5, '#ffe14a', 0)) + L('M50 22 L50 50', '#8a94a8', 3),
  link: () => pointed('#ffd9b8') + head('#ffd9b8', 25, 28) + P('M20 48 Q18 14 52 12 Q78 10 96 36 Q82 30 80 48 Q66 34 50 34 Q32 34 20 48 Z', '#3f9e3a') + P('M25 46 Q40 28 62 34 L75 50 L60 42 L58 52 L46 40 L36 50 L36 42 Z', '#f2cf4a') + eyes(57, '#2b6fe8', 10) + smile(73, 7),
  sheik: () => pointed('#e8b890') + head('#e8b890', 25, 29) + P('M22 50 Q18 14 50 14 Q82 14 78 50 Q66 34 50 36 Q34 34 22 50 Z', '#eef0f6') + P('M36 34 Q60 30 72 62 L60 52 Q54 40 36 34 Z', '#f2d86a') + eyes(54, '#c4281c', 10, 5, 4.5) + P('M22 64 Q50 56 78 64 Q76 90 50 92 Q24 90 22 64 Z', '#2f3f6e') + L('M50 20 L50 30', '#c4281c', 4),
  ganondorf: () => pointed('#a89a5e') + head('#a89a5e', 27, 31) + P('M22 50 Q16 16 40 18 L50 26 L60 18 Q84 16 78 50 Q70 30 50 34 Q30 30 22 50 Z', '#d8521c') + C(50, 41, 4.5, '#ffd23a') + both(L('M30 48 L46 53', '#8a2c10', 5)) + eyes(57, '#d8a01c', 11, 4.5, 3.5) + P('M24 62 Q32 80 50 70 Q68 80 76 62 Q80 90 50 94 Q20 90 24 62 Z', '#d8521c') + L('M41 74 L59 74'),
  cloud: () => head('#ffd9b8', 25, 27, 60) + P('M22 62 L6 54 L18 46 L4 28 L24 32 L22 8 L40 22 L52 2 L62 22 L82 8 L78 32 L98 30 L82 46 L94 58 L76 60 L72 42 L62 54 L58 38 L46 52 L42 38 L30 52 L28 44 Z', '#f4d35a') + eyes(61, '#2fc0e8', 10, 4.5, 6) + L('M43 78 L57 78'),
  bayonetta: () => head('#f2c9ae', 23, 28, 60) + C(50, 18, 15, '#17131c') + P('M24 62 Q18 26 50 28 Q82 26 76 62 Q72 42 52 40 Q34 42 24 62 Z', '#17131c') + eyes(58, '#8a8f9c', 10, 4, 5) + both(P('M29 51 L49 51 L47 64 Q39 70 31 64 Z', 'none', 3)) + L('M49 54 L51 54') + P('M41 76 Q45 72 50 75 Q55 72 59 76 Q50 85 41 76 Z', '#c4283c', 1.5) + C(61, 71, 1.5, INK, 0) + both(C(27, 74, 3.5, '#ffd23a', 1.5)),
  gourdie: () => L('M50 18 Q50 2 64 6 Q74 12 66 18', '#6f9a38', 6) + E(50, 56, 42, 36, '#4f9c94') + both(E(28, 56, 13, 34, 'none', 2)) + E(50, 58, 27, 26, '#f3dcae') + eyes(54, '#b4562a', 11, 6, 8) + smile(71, 7) + both(C(31, 66, 1.6, '#b98a50', 0) + C(35, 69, 1.6, '#b98a50', 0)) + P('M22 30 Q36 14 50 28 Q64 14 78 30 Q64 34 50 30 Q36 34 22 30 Z', '#86b04a'),
  tusk: () => P('M16 62 Q14 18 50 18 Q86 18 84 62 Q88 92 50 92 Q12 92 16 62 Z', '#86708f') + eyes(44, '#3f6f8f', 14, 5, 6) + both(P('M26 34 Q34 26 44 34 Q34 34 26 34 Z', '#e9e2ea', 2) + P('M40 66 Q36 84 42 97 Q48 84 48 66 Z', '#fff4d8') + E(38, 63, 14, 11, '#d8c3cf') + L('M28 62 L10 58 M28 66 L10 68 M29 70 L13 77', INK, 1.8)) + E(50, 54, 7, 5, '#3c2f45'),
  moss: () => head('#a3957a', 36, 34, 54) + E(50, 57, 28, 25, '#eadfc4') + both(P('M44 48 Q30 42 22 62 Q34 66 45 58 Z', '#6f624e') + C(37, 54, 4, '#fff', 0) + C(37.5, 54.5, 2.4, INK, 0)) + E(50, 63, 6, 4.5, '#352a24') + smile(71, 9) + P('M50 22 Q34 18 32 4 Q50 6 50 22 Q52 4 70 6 Q66 20 50 22 Z', '#7da24c'),
  pepper: () => P('M50 88 L20 90 L18 74 L4 66 L12 52 L6 36 L22 32 L30 16 L50 22 L70 16 L78 32 L94 36 L88 52 L96 66 L82 74 L80 90 Z', '#f6a821') + P('M22 48 Q26 24 50 26 Q74 24 78 48 Q76 80 50 84 Q24 80 22 48 Z', '#e8633f') + P('M30 66 Q50 60 70 66 Q66 82 50 82 Q34 82 30 66 Z', '#ffe3a6', 2) + eyes(46, '#4fae3a', 15, 7, 9) + both(C(45, 60, 1.6, INK, 0)) + L('M31 67 Q50 74 69 67') + P('M46 27 L50 42 L54 27 Z', '#3b2f6b', 1.5),
  tulip: () => both(P('M30 34 Q6 40 12 72 Q14 90 24 92 Q32 74 32 50 Z', '#3f8a56')) + head('#b9d99a', 24, 27, 58) + P('M22 50 Q18 22 34 12 Q40 22 50 8 Q60 22 66 12 Q82 22 78 50 Q64 34 50 40 Q36 34 22 50 Z', '#7e5fd0') + eyes(57, '#8a3fa8', 10, 5, 7) + both(E(33, 68, 4, 2.6, '#f08a6c', 0)) + smile(73, 6) + C(50, 24, 5, '#ffd35a', 2),
  kettle: () => both(P('M16 34 L16 14 L26 14 L26 34 Z', '#4b5563')) + P('M16 60 Q14 22 50 22 Q86 22 84 60 L80 88 L20 88 Z', '#c9764a') + P('M17 40 Q50 32 83 40 L83 47 Q50 39 17 47 Z', '#e3b655') + both(C(24, 82, 2, '#4b5563', 0)) + C(36, 59, 12, '#e3b655') + C(36, 59, 8, '#ffd76a', 1.5) + C(36, 59, 3.4, '#7a3b10', 0) + C(65, 59, 10, '#e3b655') + C(65, 59, 6.5, '#ffd76a', 1.5) + C(65, 59, 2.8, '#7a3b10', 0) + L('M40 74 L40 82 M46 75 L46 83 M52 75 L52 83 M58 74 L58 82'),
};

/** The head drawing for a character as a standalone SVG, or undefined if there isn't one. */
export function portraitSvg(id: string): string | undefined {
  const draw = DRAWINGS[id];
  return draw && `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true">${draw()}</svg>`;
}
