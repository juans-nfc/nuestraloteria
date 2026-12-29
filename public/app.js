import { C as ES, EN, svg as draw, BACK } from '/cards.js';
import { MARKERS, markerSvg } from '/markers.js';
import { fireworks } from '/fest.js';
import { DECK, SPEEDS, RULES, RULE_HELP, WIN_POINTS, tablaFor, pad } from '/game.js';

const $ = q => document.querySelector(q), app = $('#app'), dlg = $('#dlg');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem('lot.' + k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('lot.' + k) : localStorage.setItem('lot.' + k, v); } catch {} } };
// My own language, for the home screen. In a room the organizer's language takes over.
const myLang = () => store.get('lang') || (/^es/i.test(navigator.language) ? 'es' : 'en');
let lang = myLang();
const speakIn = l => { lang = l; document.documentElement.lang = l; };
const t = (es, en) => lang === 'en' ? en : es;
const card = i => lang === 'en' ? { name: EN[i][0], line: EN[i][1] } : { name: ES[i][0], line: ES[i][2] };
const svg = i => draw(i, lang === 'en');
const RN = () => t(RULES, ['Line', 'Corners or center', 'Any of those', 'Full card']);
const RH = () => t(RULE_HELP, ['Four in a row: across, down or diagonal.', 'The four corners or the four in the center.', 'A line, the four corners or the four in the center.', 'All 16 cards on the tabla.']);
const names = a => a.map(x => x.name).join(t(' y ', ' and '));
const fxText = () => t('Sonidos: ', 'Sounds: ') + (sounds ? t('sí', 'on') : t('no', 'off'));
// Top bar buttons: words where there is room, an icon or a short form on phones
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const both = (long, short) => `<span class="w">${long}</span><span class="n" aria-hidden="true">${short}</span>`;
const langBtn = () => `<button type="button" class="q" data-a="lang" aria-label="${t('Idioma: español. Cambiar a inglés', 'Language: English. Switch to Spanish')}">${both(t('Español', 'English'), t('ES', 'EN'))}</button>`;
const fxInner = () => both(fxText(), icon('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/>' + (sounds ? '<path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>' : '<path d="M17 9.5l5 5M22 9.5l-5 5"/>')));
const fxBtn = () => `<button type="button" class="q" data-a="fx" aria-label="${fxText()}">${fxInner()}</button>`;
const useLang = l => { lang = l === 'en' ? 'en' : 'es'; store.set('lang', lang); document.documentElement.lang = lang; socket.auth.lang = lang; };
const socket = io({ transports: ['websocket', 'polling'], auth: { lang } });
document.documentElement.lang = lang;
const ask = (ev, d = {}) => new Promise((ok, no) => socket.timeout(8000).emit(ev, d, (e, r) => e ? no(new Error(t("Sin conexión. Inténtalo otra vez.", "No connection. Try again."))) : r?.error ? no(new Error(r.error)) : ok(r)));
let tt; const toast = m => { $('#toast').textContent = m; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3200); };
const run = f => Promise.resolve().then(f).catch(e => toast(e.message));

let me = null, room = null, seat = null, mode = '', target = 0, period = 0, spoken = -1, shownEnd = null, drawn = -1, shownK = -1;
let voice = store.get('voz');           // 0 off, 1 on. null = automatic: phones stay quiet while a TV is calling
if (voice === 'm' || voice === 'f') { store.set('who', voice); voice = '1'; }
const parts = location.pathname.split('/').filter(Boolean), isTv = parts[0] === 'tv';
let wanted = (parts[1] || '').toUpperCase();

// ---------- voice ----------
// Recorded lines when the server has them, the device's own voice when it does not.
const speaks = () => isTv ? voice !== '0' : voice ? voice !== '0' : !room?.tvs;
const who = () => room?.who || (store.get('who') === 'f' ? 'f' : 'm');
let swapped = false;                    // the voice button goes: off, on, the other caller, off
const NAMES = { esm: 'Jorge', esf: 'Dalia', enm: 'Guy', enf: 'Jenny' };
let clips = {}; const loadClips = () => fetch('/voice/index.json').then(r => r.json()).then(r => { clips = r; paintVoice(); }).catch(() => {});
const paintVoice = () => {
  const b = $('#voz'); if (!b) return;
  const on = speaks(), name = clips[lang + who()] ? NAMES[lang + who()] : '', full = t('Voz: ', 'Voice: ') + (!on ? t('no', 'off') : name || t('sí', 'on'));
  b.setAttribute('aria-label', full); b.innerHTML = both(full, on ? name || t('Voz', 'Voice') : `<s>${t('Voz', 'Voice')}</s>`);
};
// One audio element, started by a tap, so phones let it keep playing afterwards.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
const audio = new Audio(); let unlocked = false, turn = 0;
// Effects: a tap when a card is marked, a fanfare when someone calls lotería. They have their own switch.
let sounds = store.get('fx') !== '0', cheerEnd = 0;
const fx = { mark: '', win: '', party: '', tick: '', shuffle: '' };
for (const k in fx) fetch(`/sounds/${k}.mp3`).then(r => r.blob()).then(b => { const f = new FileReader(); f.onload = () => { fx[k] = f.result; }; f.readAsDataURL(b); }).catch(() => {});
const markFx = new Audio(), winFx = new Audio();
const ding = () => { if (!sounds || !fx.mark) return; if (!markFx.src) markFx.src = fx.mark; markFx.currentTime = 0; markFx.play().catch(() => {}); };
const cue = name => { if (!sounds || !fx[name]) return false; winFx.src = fx[name]; winFx.play().catch(() => {}); return true; };
// With a TV in the room it carries the big sounds, so ten phones don't play them slightly apart.
const loud = () => isTv || !room?.tvs;
// The party music gets softer after 3.2 seconds, which is when the winner is announced.
let cheerAt = 0;
const cheer = () => { hush(); cheerAt = Date.now(); const big = loud(); if (cue(big ? 'party' : 'win')) cheerEnd = cheerAt + (big ? 3300 : 2300); navigator.vibrate?.([120, 60, 120, 60, 300]); };
const announce = w => setTimeout(() => { if (room?.status === 'ended') say(['win'], '¡Lotería!', t('Ganó ', 'The winner is ') + names(w)); }, Math.max(0, cheerEnd - Date.now()));
const unlock = () => {
  if (unlocked) return;
  unlocked = true;
  if (!winFx.src) { winFx.src = SILENCE; winFx.play().catch(() => { unlocked = false; winFx.removeAttribute('src'); }); }
  if (!audio.src) { audio.src = SILENCE; audio.play().catch(() => {}); }
};
for (const ev of ['click', 'keydown']) document.addEventListener(ev, unlock, true);
const hush = () => { turn++; audio.onended = audio.onerror = null; audio.pause(); window.speechSynthesis?.cancel(); };
const play = file => new Promise((ok, no) => { audio.onended = ok; audio.onerror = no; audio.src = '/voice/' + file; audio.play().catch(no); });
const speak = words => {
  if (!words || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(words), v = speechSynthesis.getVoices();
  u.lang = t('es-MX', 'en-US'); u.voice = v.find(x => x.lang.replace('_', '-') === u.lang) || v.find(x => x.lang.startsWith(lang)) || null;
  speechSynthesis.speak(u);
};
// keys: recorded lines to play. words: the same thing for the device's voice. extra: what can only be said live, such as names.
const say = async (keys, words, extra = '') => {
  if (!speaks()) return;
  hush(); const mine = turn, set = clips[lang + who()] || {};
  if (keys.every(k => set[k])) {
    try { for (const k of keys) { await play(set[k]); if (mine !== turn) return; } return speak(extra); }
    catch { if (mine !== turn) return; }
  }
  speak(words + (extra ? ' ' + extra : ''));
};
let lock; const wake = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch {} };
document.addEventListener('visibilitychange', () => { if (!document.hidden && room) wake(); });

// ---------- 3, 2, 1 and shuffling, over whatever is on screen ----------
const over = document.createElement('div'); over.id = 'over'; over.setAttribute('aria-live', 'assertive'); document.body.append(over);
let shown = '', mixing = 0;
const overlay = () => {
  const left = room?.status === 'countdown' && (mode === 'room' || mode === 'tv') ? target - Date.now() : 0;
  const now = Date.now() < mixing ? 'mix' : left > 0 ? String(Math.min(3, Math.ceil(left / 1000))) : '';
  if (now === shown) return;
  shown = now; over.className = now ? 'on' : '';
  over.innerHTML = now === 'mix' ? `<div class="mix">${[0, 1, 2, 3, 4, 5].map(i => `<i style="--n:${i}">${BACK}</i>`).join('')}</div><p>${t('Barajando', 'Shuffling')}</p>` : now ? `<b>${now}</b><p>${t('¡Prepárense!', 'Get ready!')}</p>` : '';
  if (now && now !== 'mix' && loud()) cue('tick');
};
setInterval(overlay, 60);

// ---------- celebration ----------
const fest = document.createElement('div'); fest.id = 'fest'; fest.hidden = true; document.body.append(fest);
let festStop = () => {}, festT;
const festHtml = (e, foot) => {
  const w = e.winners, mineWon = w.some(x => x.id === me?.id), one = w[0];
  return `<div class="fest"><i class="rays"></i><div class="fin"><div class="ftext"><h1 aria-label="¡Lotería!">${[...'¡Lotería!'].map((c, i) => `<span aria-hidden="true" style="--i:${i}">${c}</span>`).join('')}</h1>
    <p class="fwho">${mineWon ? t('¡Ganaste!', 'You won!') : t('Ganó', 'The winner is')}</p><div class="d fname">${esc(names(w))}</div>${e.scored ? `<p class="fpts">+${one.points} ${t('puntos', 'points')}</p>` : ''}${foot}</div>
    ${one.cells && one.tabla ? `<div class="ftab">${tablaFor(one.tabla).map((c, i) => `<div class="${one.cells.includes(i) ? 'hit' : ''}" style="--i:${Math.max(0, one.cells.indexOf(i))}">${svg(c)}</div>`).join('')}</div>` : ''}</div></div>`;
};
const endParty = () => { if (fest.hidden) return false; clearTimeout(festT); festStop(); fest.hidden = true; fest.innerHTML = ''; return true; };
// Phones: the celebration covers the screen, then gives way to the results
const party = () => {
  fest.innerHTML = festHtml(room.end, `<button data-a="skip">${t('Ver resultado', 'See results')}</button>`); fest.hidden = false;
  festStop(); festStop = fireworks(fest.querySelector('.fest'), 10); festT = setTimeout(() => A.skip(), 11000);
};

// ---------- shared pieces ----------
const mini = h => `<svg viewBox="0 0 40 40" aria-hidden="true">${[...Array(16).keys()].map(i => `<rect x="${i % 4 * 10 + 1}" y="${(i >> 2) * 10 + 1}" width="8" height="8" rx="2" fill="${h.includes(i) ? '#d7263d' : '#c9b3a0'}"/>`).join('')}</svg>`;
const MINI = [[4, 5, 6, 7], [0, 3, 12, 15], [0, 3, 12, 15, 4, 5, 6, 7], [...Array(16).keys()]];
const rulesHtml = (sel, dis) => `<fieldset class="rules"${dis ? ' disabled' : ''}><legend>${t("Se gana con", "Win with")}</legend>${RN().map((n, i) => `<label><input type="radio" name="rule" value="${i}"${i === sel ? ' checked' : ''}>${mini(MINI[i])}<span>${n}<br><small>${WIN_POINTS[i]} ${t('puntos', 'points')}</small></span></label>`).join('')}</fieldset>`;
const speedHtml = sel => `<label>${t('Enseñar cada carta', 'Show each card')}<select id="speed">${SPEEDS.map((s, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${s} ${t('segundos', 'seconds')}</option>`).join('')}</select></label>`;
// What the caller says first
const orderHtml = v => `<label>${t('Al cantar', 'Calling order')}<select id="verse"><option value="0">${t('Carta y verso', 'Card, verse')}</option><option value="1"${v ? ' selected' : ''}>${t('Verso y carta', 'Verse, card')}</option></select></label>`;
const rule = () => +(document.querySelector('[name=rule]:checked')?.value ?? 0);
const link = p => location.origin + p + room.code;
const invite = () => t('¡Vente a jugar lotería! Entra aquí: ', 'Come play lotería with us! Join here: ') + link('/j/');

// Everyone's progress, closest to winning first
const ranked = () => [...room.players].sort((a, b) => a.need - b.need || b.marks - a.marks || a.name.localeCompare(b.name));
// Phones: just the name and how many cards are missing
const stripHtml = () => ranked().map(p => `<li class="${p.need < 2 ? 'hot' : ''}${p.on ? '' : ' off'}" aria-label="${esc(p.name)}, ${t('faltan', 'to go')} ${p.need}"><b>${p.id === me?.id ? t('Tú', 'You') : esc(p.name)}</b><span>${p.need}</span></li>`).join('');
const raceHtml = max => ranked().slice(0, max)
  .map(p => `<li class="${p.need < 2 ? 'hot' : ''}${p.on ? '' : ' off'}"><b>${esc(p.name)}${p.id === me?.id ? t(' (tú)', ' (you)') : ''}</b><span>${p.marks} ${p.marks === 1 ? t('marcada', 'marked') : t('marcadas', 'marked')}, ${p.need ? (p.need === 1 ? t('falta 1', '1 to go') : t('faltan ', '') + p.need + t('', ' to go')) : t('¡completa!', 'complete!')}</span><i><u style="width:${p.marks / 16 * 100}%"></u></i></li>`).join('');

// QR code with the invitation link of the current room
let qr = '', qrFor = '';
const needQr = then => {
  if (qrFor === room.code) return;
  const code = qrFor = room.code; qr = '';
  socket.timeout(5000).emit('qrcode', { url: link('/j/') }, (e, r) => {
    if (room?.code !== code) return;
    qr = r?.svg || ''; if (qr) return then();
    qrFor = ''; setTimeout(() => { if (room?.code === code) needQr(then); }, 2000);
  });
};
const qrImg = () => qr ? `<img class="qr" src="${qr}" alt="${t('Código QR para entrar a la sala', 'QR code to join the room')}">` : '';

// ---------- login ----------
const showLogin = () => {
  mode = 'login'; room = seat = null;
  app.innerHTML = `<main><div class="top"><span class="d"></span>${langBtn()}</div><div id="fan">${[24, 6, 16, 3].map(svg).join('')}</div><h1>Nuestra lotería</h1>
  <form class="panel" data-f="login"><h2>${wanted ? t('Te invitaron a la sala ', 'You are invited to room ') + esc(wanted) : t('Entra a jugar', 'Sign in to play')}</h2>
  <div class="row"><label>${t("Tu nombre", "Your name")}<input id="name" maxlength="20" autocomplete="nickname" required></label>
  <label>${t("PIN de 4 números", "4-number PIN")}<input id="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required></label></div>
  <p class="sm">${t("¿Primera vez? Inventa tu propio PIN, no es la clave del grupo. Con él guardas tus puntos y entras desde otro celular.", "First time? Make up a PIN of your own, not the group key. It keeps your points and lets you sign in on another phone.")}</p>
  ${wanted ? '' : `<label class="mt">${t('Clave del grupo (solo la primera vez)', 'Group key (first time only)')}<input id="access" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false"></label>`}
  <button class="wide mt">${t('Entrar', 'Sign in')}</button></form></main>`;
};

// ---------- home ----------
const showHome = async () => {
  speakIn(myLang());
  mode = 'home'; room = seat = null; history.replaceState(null, '', '/');
  app.innerHTML = `<main><div class="top"><span class="d">${t('Hola', 'Hi')}, ${esc(me.name)} <span id="rec"></span></span>${langBtn()}<button class="q" data-a="logout">${t('Salir', 'Sign out')}</button></div>
  <form class="panel" data-f="join"><h2>${t("Entrar a un juego", "Join a game")}</h2><div class="row"><input id="code" class="code" maxlength="4" placeholder="${t('Código', 'Code')}" aria-label="${t('Código de la sala', 'Room code')}" autocomplete="off"><button>${t('Entrar', 'Join')}</button></div></form>
  <form class="panel" data-f="create"><h2>${t('Empezar un juego', 'Start a game')}</h2>${rulesHtml(+(store.get('rule') || 0))}<div class="row">${speedHtml(+(store.get('speed') || 1))}${orderHtml(store.get('verse') === '1')}</div>
  <button class="wide mt">${t('Empezar', 'Start')}</button></form>
  <p class="mt"><a class="btn q wide" href="/tablas.pdf" target="_blank">${t("Tablas para imprimir", "Printable tablas")}</a></p></main>`;
  run(async () => { const { wins, games } = await ask('stats'); if ($('#rec')) { $('#rec').textContent = `(${wins}/${games})`; $('#rec').title = t(`${wins} ganados de ${games} jugados`, `${wins} won of ${games} played`); } });
};

// ---------- room ----------
const enterRoom = r => { seat = r.me; wanted = ''; spoken = drawn = -1; shownK = -1; shownEnd = null; history.replaceState(null, '', '/j/' + r.code); wake(); if (room) paintRoom(); if (r.fresh) run(() => A.pick()); };
const roomShell = () => {
  mode = 'room';
  app.innerHTML = `<main class="room"><div><div class="play"><div class="top"><button class="d code2" data-a="invite" aria-label="${t('Sala', 'Room')} ${esc(room.code)}. ${t('Ver código QR', 'Show QR code')}"><span>${esc(room.code)}</span><svg viewBox="0 0 21 21" aria-hidden="true"><path fill="currentColor" d="M0 0h9v9H0zM2 2v5h5V2zM12 0h9v9h-9zM14 2v5h5V2zM0 12h9v9H0zM2 14v5h5v-5zM3 3h3v3H3zM15 3h3v3h-3zM3 15h3v3H3zM12 12h3v3h-3zM18 12h3v3h-3zM15 15h3v3h-3zM12 18h3v3h-3zM18 18h3v3h-3z" fill-rule="evenodd"/></svg></button><button class="q" data-a="invite" id="inv" aria-label="${t('Invitar', 'Invite')}">${both(t('Invitar', 'Invite'), icon('<circle cx="9" cy="8" r="4"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/>'))}</button><button class="q" data-a="voice" id="voz"></button>${fxBtn()}${langBtn()}<button class="q" data-a="leave" aria-label="${t('Salir', 'Leave')}">${both(t('Salir', 'Leave'), icon('<path d="M6 6l12 12M18 6L6 18"/>'))}</button></div>
  <div id="lobby"></div><div id="host2"></div>
  <div id="now" class="panel"><div id="cur"></div><div><div class="pline"><div class="prog"><i></i></div><span class="cnt"></span></div><h2 id="nm" aria-live="polite"></h2><p id="rid"></p></div><div id="pw"><span class="cnt"></span><div id="past" aria-label="${t('Cartas anteriores', 'Earlier cards')}"></div></div></div>
  <div class="info"><p><span id="tn"></span><span id="rl"></span></p><div id="ctl"></div><button class="q ic" data-a="markers" id="mk"></button></div>
  <ul class="race strip" id="strip" aria-label="${t('Jugadores', 'Players')}"></ul>
  <div id="fit"><div id="board"><div id="tabla"></div><div class="panel" id="wait" hidden></div><aside class="panel" id="side"><h2>${t('Jugadores', 'Players')}</h2><ul class="race" id="race"></ul></aside></div></div>
  <div class="acts"><button class="q" id="sw"></button><button class="lot" data-a="claim" id="lot">¡Lotería!</button></div></div>
</div></main>`;
};
const set = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };
const countHtml = () => `<b>${room.k}</b> ${t('de', 'of')} ${DECK}`;
const nowPlaying = () => {
  document.querySelectorAll('.cnt').forEach(e => set(e, countHtml()));
  const k = room.k, x = room.called[k - 1];
  period = SPEEDS[room.speed] * 1000; target = Date.now() + room.left;
  if (k === shownK) return; shownK = k;
  set($('#cur'), k ? svg(x) : BACK);
  $('#past').innerHTML = room.called.slice(Math.max(0, k - 6), Math.max(0, k - 1)).reverse().map(svg).join('');
  if (k) callCard(k, x);
};
// At the fastest speed there is only time for the name
const sayCard = x => { const { name, line } = card(x); if (!room.speed) say(['n' + x], name); else if (room.verse) say(['r' + x, 'n' + x], line + ' ' + name); else say(['n' + x, 'r' + x], name + '. ' + line); };
const callCard = (k, x) => { if (spoken >= 0 && k > spoken && room.status !== 'ended') sayCard(x); spoken = k; };
const paintRoom = () => {
  if (mode !== 'room' || !$('#lobby')) roomShell();
  const host = room.host === me.id, st = room.status, live = st !== 'lobby' && st !== 'ended', hostOn = room.players.find(p => p.id === room.host)?.on;
  if (st === 'lobby' || st === 'countdown') { spoken = 0; shownK = -1; } else if (spoken < 0) spoken = room.k;
  paintVoice();
  $('#now').hidden = st === 'lobby';
  if (st !== 'lobby' && dlg.open && dlg.querySelector('.pickt')) dlg.close();
  set($('#lobby'), st !== 'lobby' ? '' : `<div class="panel lob">
    <div class="line"><div class="who">${room.players.map(p => `<span class="${p.on ? '' : 'off'}">${esc(p.name)}${p.id === room.host ? t(" (organiza)", " (host)") : ''}</span>`).join('')}</div><button data-a="invite">${t('Invitar', 'Invite')}</button></div>
    <div class="line">${mini(MINI[room.rule])}<p><b>${RN()[room.rule]}</b><br>${host ? t(`Una carta cada ${SPEEDS[room.speed]} segundos`, `A card every ${SPEEDS[room.speed]} seconds`) : t('Esperando a que empiece', 'Waiting for the host to start')}</p>${host ? `<button class="q" data-a="setup">${t('Cambiar', 'Change')}</button><button class="q" data-a="shuffle">${t('Barajar', 'Shuffle')}</button>` : ''}</div></div>`);
  if (st !== 'lobby') {
    nowPlaying(); const x = room.called[room.k - 1];
    $('#nm').textContent = st === 'countdown' ? t('¡Prepárense!', 'Get ready!') : room.k ? card(x).name : t("Sin cartas", "No cards");
    $('#rid').textContent = st === 'paused' ? t("En pausa.", "Paused.") : room.k === DECK ? t("Última carta. ", "Last card. ") + card(x).line : room.k ? card(x).line : '';
  }
  // tabla
  $('#tabla').hidden = !seat; $('#rl').textContent = RN()[room.rule];
  $('#tn').textContent = seat ? 'Tabla ' + pad(seat.tabla) : t("Sin tabla", "No tabla");
  if (seat && drawn !== seat.tabla) {
    drawn = seat.tabla;
    $('#tabla').innerHTML = tablaFor(seat.tabla).map((c, i) => `<button data-a="mark" data-i="${i}" class="${seat.marks[i] ? 'on' : ''}" aria-pressed="${!!seat.marks[i]}" aria-label="${card(c).name}">${svg(c)}<span class="mk">${markerSvg(me.marker, i)}</span></button>`).join('');
  }
  set($('#mk'), markerSvg(me.marker)); $('#mk').title = t('Ficha', 'Marker'); $('#mk').setAttribute('aria-label', t('Cambiar ficha', 'Change marker'));
  $('.play').classList.toggle('one', !!seat || st !== 'lobby');
  const wait = !seat && st !== 'lobby'; $('#wait').hidden = !wait;
  if (wait) set($('#wait'), `<h2>${live ? t('Ya empezó la partida', 'The game already started') : t('Ya casi te toca', 'You are up next')}</h2><p>${t('Quédate aquí. En la próxima ronda escoges tu tabla.', 'Stay here. You will choose your tabla for the next round.')}</p>`); $('#inv').hidden = st === 'lobby'; app.querySelector('.top [data-a=lang]').hidden = !host;
  // The big button is always the next thing to do
  const over = st === 'ended', [act, label] = st === 'lobby' ? ['start', t('Empezar', 'Start')] : over ? (host ? ['again', t('Otra ronda', 'Another round')] : ['result', t('Ver resultado', 'See results')]) : ['claim', '¡Lotería!'];
  $('#lot').dataset.a = act; $('#lot').textContent = label; $('#lot').hidden = st === 'lobby' ? !host : !over && !seat;
  const sw = $('#sw'); sw.hidden = !(st === 'lobby' && seat) && !(over && host); sw.dataset.a = over ? 'result' : 'pick'; sw.textContent = over ? t('Ver resultado', 'See results') : t('Escoger tabla', 'Choose tabla');
  sw.classList.toggle('grow', $('#lot').hidden); $('#mk').hidden = !seat || over;
  // organizer
  set($('#ctl'), host && live ? [
    st === 'paused' ? ['go', t('Seguir', 'Resume'), '<path d="M7 4l13 8-13 8z" fill="currentColor"/>'] : ['pause', t('Pausa', 'Pause'), '<path d="M8 5v14M16 5v14" stroke-width="4.5"/>'],
    ['next', t('Siguiente carta', 'Next card'), '<path d="M5 5l9 7-9 7z" fill="currentColor"/><path d="M19 5v14"/>'],
    ['shuffle', t('Barajar y empezar de nuevo', 'Shuffle and start over'), '<path d="M3 7h3.5c5 0 6 10 11 10H21M3 17h3.5c1.8 0 3-1.3 4-3M13.5 10c1-1.7 2.2-3 4-3H21M18 4l3 3-3 3M18 14l3 3-3 3"/>'],
    ['stop', t('Terminar sin ganador', 'End with no winner'), '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>']
  ].map(([a, n, d]) => `<button class="${a === 'go' ? '' : 'q '}ic" data-a="${a}" aria-label="${n}" title="${n}">${icon(d)}</button>`).join('') : '');
  set($('#host2'), !host && hostOn === false ? `<button class="q wide" data-a="takeover">${t('Organizar yo', 'Take over as host')}</button>` : '');
  const race = st !== 'lobby' && room.players.length ? raceHtml(60) : '';
  $('main').classList.toggle('racing', !!race);
  set($('#race'), race); set($('#strip'), race && stripHtml());
  if (st === 'ended' && room.end && shownEnd !== room.end) { if (!shownEnd) { if (room.end.winners.length && Date.now() - cheerAt < 1000) { party(); announce(room.end.winners); } else showEnd(); } shownEnd = room.end; }
  if (st !== 'ended') { endParty(); if (shownEnd && dlg.open) dlg.close(); shownEnd = null; }
};
const inviteHtml = () => {
  const body = encodeURIComponent(invite());
  return `<div class="row"><a class="btn" href="sms:?&body=${body}">${t("Mensaje de texto", "Text message")}</a><a class="btn" href="https://wa.me/?text=${body}" target="_blank" rel="noopener">WhatsApp</a>${navigator.share ? '<button type="button" class="q" data-a="share">' + t('Compartir', 'Share') + '</button>' : ''}<button type="button" class="q" data-a="copy">${t("Copiar enlace", "Copy link")}</button></div>
  <p class="sm mt">${t('En la tele abre', 'On the TV open')} <b>${esc(location.host)}/tv</b> ${t('y escribe', 'and enter')} <b>${esc(room.code)}</b>.</p>`;
};
const winHtml = w => w.cells && w.tabla ? `<div class="mini">${tablaFor(w.tabla).map((c, i) => w.cells.includes(i) ? svg(c).replace('class="card"', 'class="card w"') : svg(c)).join('')}</div>` : '';
const showEnd = () => {
  const e = room.end; if (!e) return;
  dlg.innerHTML = `<div class="won">${e.winners.length ? `<h2>¡Lotería!</h2><p>${t('Ganó', 'Winner:')} ${esc(names(e.winners))}</p>${winHtml(e.winners[0])}` : `<h2>${t('Nadie ganó', 'Nobody won')}</h2>`}</div>
  ${e.scored ? `<table><thead><tr><th></th><th>${t('Jugador', 'Player')}</th><th>${t('Puntos', 'Points')}</th></tr></thead><tbody>${e.results.map((r, i) => `<tr class="${r.id === me.id ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td class="p">${r.points > 0 ? '+' : ''}${r.points}</td></tr>`).join('')}</tbody></table>` : t("<p>Jugaste a solas, así que esta fue de práctica y no da puntos.</p>", "<p>You played alone, so this one was practice and earns no points.</p>")}
  <div class="row mt">${room.host === me.id ? `<button data-a="again">${t('Otra ronda', 'Another round')}</button>` : ''}<button class="q" data-a="close">${t('Cerrar', 'Close')}</button></div>`;
  if (!dlg.open) dlg.showModal();
};

// ---------- TV ----------
const showTvStart = () => {
  mode = 'tvstart';
  app.innerHTML = `<main><div class="top"><span class="d"></span>${langBtn()}</div><h1>${t('Lotería en la tele', 'Lotería on TV')}</h1><form class="panel" data-f="tv"><h2>${t('Código de la sala', 'Room code')}</h2><div class="row"><input id="code" class="code" maxlength="4" value="${esc(wanted)}" aria-label="${t('Código de la sala', 'Room code')}" autocomplete="off" autofocus><button>${t("Abrir pantalla", "Open screen")}</button></div><p class="sm">${t("Este botón también activa la voz y la pantalla completa.", "This button also turns on the voice and full screen.")}</p></form></main>`;
};
const paintTv = () => {
  if (mode !== 'tv') { mode = 'tv'; app.innerHTML = `<div class="tv"><header><span class="d">Nuestra lotería</span><span id="th"></span><button class="q" data-a="voice" id="voz"></button>${fxBtn()}${langBtn()}</header><div class="stage" id="stage"></div><div class="bar" id="bar"></div></div><div id="tw"></div>`; spoken = room.k; shownK = -1; }
  paintVoice();
  const st = room.status, k = room.k, x = room.called[k - 1];
  period = SPEEDS[room.speed] * 1000; target = Date.now() + room.left;
  $('#th').textContent = RN()[room.rule];
  needQr(() => mode === 'tv' && paintTv());
  if (st === 'lobby' || !k) {
    shownK = -1; spoken = 0;
    set($('#stage'), `<div class="big">${qrImg()}</div><div><p>${t('Escanea para jugar, o entra a', 'Scan to play, or go to')} ${esc(location.host)} ${t('con el código', 'and enter')}</p><div class="d">${esc(room.code)}</div><p class="sm"></p><div class="who">${room.players.map(p => `<span class="${p.on ? '' : 'off'}">${esc(p.name)}</span>`).join('')}</div></div>`);
  } else {
    set($('#stage'), `<div class="big">${svg(x)}</div><div><div class="pline"><div class="prog"><i></i></div><span class="cnt">${countHtml()}</span></div><p id="tvr"></p><div class="join">${qrImg()}<div><span>${t('Escanea para la próxima ronda', 'Scan to join the next round')}</span><div class="d">${esc(room.code)}</div><div class="past">${room.called.slice(Math.max(0, k - 6), k - 1).reverse().map(svg).join('')}</div></div></div><ul class="race" id="tvp"></ul></div>`);
    set($('#tvp'), raceHtml(6));
    $('#tvr').textContent = st === 'paused' ? t("En pausa", "Paused") : card(x).line;
    if (k !== shownK) { shownK = k; callCard(k, x); }
  }
  const bar = $('#bar'), key = st + lang;
  if (bar.dataset.k !== key) {
    bar.dataset.k = key;
    bar.innerHTML = st === 'lobby' ? `<button data-a="start">${t('Empezar', 'Start')}</button><button class="q" data-a="shuffle">${t('Barajar', 'Shuffle')}</button>`
      : st === 'playing' ? `<button data-a="pause">${t('Pausa', 'Pause')}</button><button class="q" data-a="next">${t('Siguiente', 'Next')}</button><button class="q" data-a="shuffle">${t('Barajar', 'Shuffle')}</button>`
      : st === 'paused' ? `<button data-a="go">${t('Seguir', 'Resume')}</button><button class="q" data-a="next">${t('Siguiente', 'Next')}</button><button class="q" data-a="shuffle">${t('Barajar', 'Shuffle')}</button>` : '';
    bar.querySelector('button')?.focus({ preventScroll: true });
  }
  if (st === 'ended' && room.end) {
    if (!shownEnd) {
      shownEnd = room.end; const w = room.end.winners, foot = `<p id="top"></p><button data-a="again">${t('Otra ronda', 'Another round')}</button>`;
      festStop(); $('#tw').innerHTML = w.length ? festHtml(room.end, foot) : `<div class="tvwin"><h1>${t('Nadie ganó', 'Nobody won')}</h1>${foot}</div>`;
      if (w.length) festStop = fireworks($('#tw .fest'), 22);
      $('#tw button').focus({ preventScroll: true });
      if (w.length) announce(w);
      run(async () => { const { rows } = await ask('board', { month: true }); if ($('#top') && rows.length) $('#top').textContent = t("Este mes: ", "This month: ") + rows.slice(0, 5).map((r, i) => `${i + 1}. ${r.name} ${r.points}`).join('   '); });
    }
  } else { festStop(); $('#tw').innerHTML = ''; shownEnd = null; }
};

// ---------- actions ----------
const twice = (b, q = t('¿Seguro?', 'Sure?')) => { if (b.dataset.sure) return true; const o = b.innerHTML; b.dataset.sure = 1; b.innerHTML = q; setTimeout(() => { if (b.isConnected) { b.innerHTML = o; delete b.dataset.sure; } }, 3000); return false; };
// Icon buttons have no room for a question, so it goes in the message at the bottom
const sure = (b, short, long) => { if (twice(b, b.classList.contains('ic') ? '<b>?</b>' : short)) return true; if (b.classList.contains('ic')) toast(long); return false; };
const A = {
  lang: async () => {
    if (mode === 'room' || mode === 'tv') {   // changes it for everyone; the new language comes back with the room
      const l = lang === 'en' ? 'es' : 'en'; await ask('sound', { lang: l }); store.set('lang', l); if (!isTv) await ask('lang', { lang: l }); return;
    }
    useLang(lang === 'en' ? 'es' : 'en');
    if (mode === 'login') showLogin(); else if (mode === 'home') showHome(); else if (mode === 'tvstart') showTvStart();
    await ask('lang', { lang });
  },
  logout: async () => { await ask('logout', { token: store.get('token') }); store.set('token', null); me = null; showLogin(); },
  markers: () => {
    dlg.innerHTML = `<h2>${t('¿Con qué marcas tu tabla?', 'What do you mark with?')}</h2><div class="picks">${Object.entries(MARKERS).map(([id, m]) => `<button class="q" data-a="marker" data-id="${id}" aria-pressed="${id === (me.marker || 'bean')}">${markerSvg(id)}<span>${t(m[0], m[1])}</span></button>`).join('')}</div><button class="q wide mt" data-a="close">${t('Cerrar', 'Close')}</button>`;
    dlg.showModal();
  },
  marker: async b => {
    await ask('marker', { marker: b.dataset.id }); me.marker = b.dataset.id; dlg.close();
    document.querySelectorAll('#tabla .mk').forEach((x, i) => { x.innerHTML = markerSvg(me.marker, i); }); paintRoom();
  },
  setup: () => {
    dlg.innerHTML = `<h2>${t('Reglas del juego', 'Game rules')}</h2>${rulesHtml(room.rule)}<div class="row">${speedHtml(room.speed)}${orderHtml(room.verse)}</div><button class="wide mt" data-a="close">${t('Listo', 'Done')}</button>`;
    dlg.showModal();
  },
  invite: () => { dlg.innerHTML = `<h2>${t('Invitar a la sala', 'Invite to room')} ${esc(room.code)}</h2><div id="dqr">${qrImg()}</div>${inviteHtml()}<button class="q wide mt" data-a="close">${t('Cerrar', 'Close')}</button>`; dlg.showModal(); needQr(() => { if ($('#dqr')) $('#dqr').innerHTML = qrImg(); }); },
  share: () => navigator.share({ text: invite() }).catch(() => {}),
  copy: async () => { try { await navigator.clipboard.writeText(link('/j/')); toast(t("Enlace copiado", "Link copied")); } catch { toast(link('/j/')); } },
  close: () => dlg.close(), result: () => showEnd(), skip: () => { if (endParty() && room?.status === 'ended') showEnd(); },
  fx: b => { sounds = !sounds; store.set('fx', sounds ? '1' : '0'); b.innerHTML = fxInner(); b.setAttribute('aria-label', fxText()); if (!sounds) winFx.pause(); ding(); },
  voice: async () => {
    const mayPick = (isTv || room?.host === me?.id) && clips[lang + 'm'] && clips[lang + 'f'];
    if (!speaks()) { voice = '1'; swapped = false; }
    else if (mayPick && !swapped) { swapped = true; const w = who() === 'm' ? 'f' : 'm'; await ask('sound', { who: w }); room.who = w; store.set('who', w); voice = '1'; }
    else { voice = '0'; swapped = false; }
    store.set('voz', voice); if (voice === '0') hush(); else say(['on'], t('Voz activada', 'Voice on')); paintVoice();
  },
  leave: async b => { if (room.status !== 'lobby' && room.status !== 'ended' && !twice(b, both(t('¿Seguro?', 'Sure?'), '?'))) return toast(t('Toca otra vez para salir.', 'Tap again to leave.')); await ask('leave'); hush(); winFx.pause(); endParty(); room = null; lock?.release?.(); showHome(); },
  swap: async b => { seat = (await ask('swap', b.dataset.id ? { tabla: +b.dataset.id } : {})).me; dlg.close(); paintRoom(); },
  pick: async () => {
    const { tablas } = await ask('tablas'); if (room?.status !== 'lobby' || !seat) return;
    const one = (id, now) => `<button class="q" data-a="${now ? 'close' : 'swap'}" data-id="${id}" aria-pressed="${!!now}"><span class="ptab" aria-hidden="true">${tablaFor(id).map(svg).join('')}</span><span>Tabla ${pad(id)}${now ? t(', la tuya', ', yours') : ''}</span></button>`;
    dlg.innerHTML = `<div class="pickt"><h2>${t('Escoge tu tabla', 'Choose your tabla')}</h2><div class="row"><button data-a="swap">${t('Al azar', 'Random')}</button><button class="q" data-a="pick">${t('Ver otras', 'Show others')}</button></div><div class="ptabs">${one(seat.tabla, true)}${tablas.slice(0, 5).map(x => one(x)).join('')}</div><button class="q wide" data-a="close">${t('Cerrar', 'Close')}</button></div>`;
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  },
  start: () => ask('start'), pause: () => ask('pause'), go: () => ask('go'), next: () => ask('next'), takeover: () => ask('takeover'),
  again: async () => { await ask('again'); if (dlg.open) dlg.close(); },
  // During a game shuffling starts over, so it asks first.
  shuffle: b => (room.status === 'lobby' || sure(b, t('¿Empezar de nuevo?', 'Start over?'), t('Toca otra vez para barajar y empezar de nuevo.', 'Tap again to shuffle and start over.'))) && ask('shuffle'),
  stop: b => sure(b, t('¿Seguro?', 'Sure?'), t('Toca otra vez para terminar sin ganador.', 'Tap again to end with no winner.')) && ask('stop'),
  mark: async b => {
    const i = +b.dataset.i, on = !seat.marks[i], paint = v => { seat.marks[i] = v; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); };
    if (['lobby', 'ended', 'countdown'].includes(room.status)) return;
    if (on && !room.called.includes(tablaFor(seat.tabla)[i])) { b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); return toast(card(tablaFor(seat.tabla)[i]).name + t(" todavía no sale.", " hasn't come up yet.")); }
    paint(on); if (on) ding(); try { await ask('mark', { i, on }); } catch (e) { paint(!on); throw e; }
  },
  claim: async () => { const r = await ask('claim'); if (!r.won) toast(`${t('Todavía no la tienes.', 'Not yet.')} ${RH()[room.rule]} ${t('Pierdes 1 punto.', 'You lose 1 point.')}`); },
};
const F = {
  login: async () => { const r = await ask('login', { name: $('#name').value, pin: $('#pin').value, access: $('#access')?.value, room: wanted }); store.set('token', r.token); me = r.player; if (me.lang && me.lang !== lang) useLang(me.lang); await ask('lang', { lang }); await arrive(); },
  join: async () => enterRoom(await ask('join', { code: $('#code').value })),
  create: async () => { const o = { rule: rule(), speed: +$('#speed').value, verse: $('#verse').value === '1' }; store.set('verse', o.verse ? '1' : '0'); Object.assign(o, { lang, who: who() }); store.set('rule', o.rule); store.set('speed', o.speed); enterRoom(await ask('create', o)); },
  tv: async () => { const code = $('#code').value; document.documentElement.requestFullscreen?.().catch(() => {}); say(['hi'], t("¡Bienvenidos a la lotería!", "Welcome to lotería!")); const r = await ask('watch', { code }); wanted = r.code; history.replaceState(null, '', '/tv/' + r.code); wake(); if (room) paintTv(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) run(() => A[b.dataset.a](b)); });
// TV remotes and keyboards: arrows move between buttons, OK presses, play/pause works directly.
document.addEventListener('keydown', e => {
  if (mode !== 'tv' || !room) return;
  const b = [...document.querySelectorAll(room.status === 'ended' ? '#tw button' : '#bar button, .tv header button')], i = b.indexOf(document.activeElement);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step && b.length) { e.preventDefault(); b[(i + step + b.length) % b.length].focus(); }
  else if (['MediaPlayPause', 'MediaPlay', 'MediaPause'].includes(e.key) || (e.key === ' ' && i < 0)) {
    e.preventDefault(); const a = { lobby: 'start', playing: 'pause', paused: 'go', ended: 'again' }[room.status]; if (a) run(() => A[a]());
  }
});
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target.dataset.f; if (f) run(F[f]); });
document.addEventListener('change', e => {
  if (mode !== 'room') return;
  if (e.target.name === 'rule' || ['speed', 'verse'].includes(e.target.id)) run(() => ask('settings', { rule: rule(), speed: +$('#speed').value, verse: $('#verse').value === '1' }));
});

loadClips();
// ---------- connection ----------
const arrive = async () => { if (wanted) { try { return enterRoom(await ask('join', { code: wanted })); } catch (e) { wanted = ''; toast(e.message); } } showHome(); };
socket.on('room', r => {
  const was = room?.code === r.code ? room.status : ''; room = r; target = Date.now() + r.left;
  if (r.lang && r.lang !== lang) { speakIn(r.lang); if (mode === 'room' || mode === 'tv') { if (dlg.querySelector('.pickt')) dlg.close(); if (mode === 'tv') { wanted = r.code; shownEnd = null; } mode = ''; shownK = drawn = -1; } }
  if (r.status !== 'ended' && was === 'ended') winFx.pause();
  if (r.status === 'ended' && r.end?.winners.length && (was === 'playing' || was === 'paused')) cheer();
  if (isTv) { if (mode === 'tv' || wanted) paintTv(); } else if (me && seat !== undefined && (mode === 'room' || r.code)) paintRoom();
  if (r.status === 'countdown' && was !== 'countdown') scrollTo(0, 0);
});
socket.on('shuffled', () => { mixing = Date.now() + 1500; hush(); if (loud()) cue('shuffle'); overlay(); });
socket.on('me', m => {
  const waiting = !seat; seat = m; drawn = -1; if (mode !== 'room') return;
  paintRoom(); if (waiting && m && room?.status === 'lobby') run(() => A.pick());
});
socket.on('connect', () => run(async () => {
  if (isTv) { if (mode === 'tv') await ask('watch', { code: room.code }); else showTvStart(); return; }
  const token = store.get('token');
  if (!token) return mode === 'login' || showLogin();
  try { me = (await ask('resume', { token })).player; if (me.lang && me.lang !== lang) { useLang(me.lang); await ask('lang', { lang }); } } catch { store.set('token', null); return showLogin(); }
  if (mode === 'room' && room) { try { const r = await ask('join', { code: room.code }); seat = r.me; drawn = -1; paintRoom(); } catch { showHome(); } }
  else if (mode !== 'home') await arrive();
}));
socket.on('disconnect', () => toast(t("Se cortó la conexión. Reconectando.", "Connection lost. Reconnecting.")));
setInterval(() => { const i = $('.prog i'); if (i && room) i.style.width = room.status === 'playing' && room.k < DECK ? Math.min(100, Math.max(0, 100 - (target - Date.now()) / period * 100)) + '%' : '0%'; }, 200);
if (!isTv && !store.get('token')) showLogin();
