// The recorded caller: which lines exist, their file names, and what is on disk.
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { C, EN } from './public/cards.js';

export const VOICES = {
  es: { m: 'es-MX-JorgeNeural', f: 'es-MX-DaliaNeural' },
  en: { m: 'en-US-GuyNeural', f: 'en-US-JennyNeural' }
};
const texts = lang => {
  const es = lang === 'es', out = es
    ? { hi: '¡Bienvenidos a la lotería!', win: '¡Lotería!', on: 'Voz activada' }
    : { hi: 'Welcome to lotería!', win: 'Lotería!', on: 'Voice on' };
  C.forEach((c, i) => { out['n' + i] = (es ? c[0] : EN[i][0]) + '.'; out['r' + i] = es ? c[2] : EN[i][1]; });
  return out;
};
// The name comes from the words, so a card that changes gets a new recording.
export const LINES = Object.entries(VOICES).flatMap(([lang, v]) => Object.entries(v).flatMap(([who, voice]) =>
  Object.entries(texts(lang)).map(([key, text]) => ({ set: lang + who, key, voice, text, file: `${voice}/${createHash('sha1').update(text).digest('hex').slice(0, 16)}.mp3` }))));

// { esm: { n0: 'file', ... }, ... } with only the recordings that exist
export const recorded = dir => {
  const have = new Set(), out = {};
  for (const v of Object.values(VOICES).flatMap(x => Object.values(x))) { try { for (const f of readdirSync(join(dir, v))) have.add(v + '/' + f); } catch {} }
  for (const l of LINES) if (have.has(l.file)) (out[l.set] ||= {})[l.key] = l.file;
  return out;
};
