import { C as ES, EN, svg as draw, BACK } from '/cards.js';
import { MARKERS, markerSvg } from '/markers.js';
import { DECK, SPEEDS, RULES, RULE_HELP, WIN_POINTS, tablaFor, pad } from '/game.js';

const $ = q => document.querySelector(q), app = $('#app'), dlg = $('#dlg');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem('lot.' + k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('lot.' + k) : localStorage.setItem('lot.' + k, v); } catch {} } };
let lang = store.get('lang') || (/^es/i.test(navigator.language) ? 'es' : 'en');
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
const langBtn = () => `<button type="button" class="q" data-a="lang" aria-label="${t('English', 'Español')}">${both(t('English', 'Español'), t('EN', 'ES'))}</button>`;
const fxInner = () => both(fxText(), icon('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/>' + (sounds ? '<path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>' : '<path d="M17 9.5l5 5M22 9.5l-5 5"/>')));
const fxBtn = () => `<button type="button" class="q" data-a="fx" aria-label="${fxText()}">${fxInner()}</button>`;
const useLang = l => { lang = l === 'en' ? 'en' : 'es'; store.set('lang', lang); document.documentElement.lang = lang; socket.auth.lang = lang; };
const socket = io({ transports: ['websocket', 'polling'], auth: { lang } });
document.documentElement.lang = lang;
const ask = (ev, d = {}) => new Promise((ok, no) => socket.timeout(8000).emit(ev, d, (e, r) => e ? no(new Error(t("Sin conexión. Inténtalo otra vez.", "No connection. Try again."))) : r?.error ? no(new Error(r.error)) : ok(r)));
let tt; const toast = m => { $('#toast').textContent = m; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3200); };
const run = f => Promise.resolve().then(f).catch(e => toast(e.message));

let me = null, room = null, seat = null, mode = '', target = 0, period = 0, spoken = -1, shownEnd = null, drawn = -1, shownK = -1;
let voice = store.get('voz');           // 0 off, m or f. null = automatic: phones stay quiet while a TV is calling
if (voice === '1') voice = 'm';
const parts = location.pathname.split('/').filter(Boolean), isTv = parts[0] === 'tv';
let wanted = (parts[1] || '').toUpperCase();

// ---------- voice ----------
// Recorded lines when the server has them, the device's own voice when it does not.
const speaks = () => isTv ? voice !== '0' : voice ? voice !== '0' : !room?.tvs;
const who = () => voice === 'f' ? 'f' : 'm';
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
// The party music gets softer after 2.4 seconds, which is when the winner is announced.
const cheer = () => { hush(); if (cue(loud() ? 'party' : 'win')) cheerEnd = Date.now() + 2500; };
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

// ---------- shared pieces ----------
const mini = h => `<svg viewBox="0 0 40 40" aria-hidden="true">${[...Array(16).keys()].map(i => `<rect x="${i % 4 * 10 + 1}" y="${(i >> 2) * 10 + 1}" width="8" height="8" rx="2" fill="${h.includes(i) ? '#d7263d' : '#c9b3a0'}"/>`).join('')}</svg>`;
const MINI = [[4, 5, 6, 7], [0, 3, 12, 15], [0, 3, 12, 15, 4, 5, 6, 7], [...Array(16).keys()]];
const rulesHtml = (sel, dis) => `<fieldset class="rules"${dis ? ' disabled' : ''}><legend>${t("Se gana con", "Win with")}</legend>${RN().map((n, i) => `<label><input type="radio" name="rule" value="${i}"${i === sel ? ' checked' : ''}>${mini(MINI[i])}<span>${n}<br><small>${WIN_POINTS[i]} ${t('puntos', 'points')}</small></span></label>`).join('')}</fieldset>`;
const speedHtml = sel => `<label>${t("Cada carta", "Each card")}<select id="speed">${SPEEDS.map((s, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${s} ${t('segundos', 'seconds')}</option>`).join('')}</select></label>`;
const rule = () => +(app.querySelector('[name=rule]:checked')?.value ?? 0);
const link = p => location.origin + p + room.code;
const invite = () => t('¡Vente a jugar lotería! Entra aquí: ', 'Come play lotería with us! Join here: ') + link('/j/');
const boardHtml = rows => rows.length ? `<table><thead><tr><th></th><th>${t('Jugador', 'Player')}</th><th>${t('Ganadas', 'Won')}</th><th>${t('Puntos', 'Points')}</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.id === me?.id ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.wins} ${t('de', 'of')} ${r.games}</td><td class="p">${r.points}</td></tr>`).join('')}</tbody></table>` : t("<p>Todavía no hay partidas. ¡Estrenen la tabla!</p>", "<p>No games yet. Be the first!</p>");

// Everyone's progress, closest to winning first
const raceHtml = max => [...room.players].sort((a, b) => a.need - b.need || b.marks - a.marks || a.name.localeCompare(b.name)).slice(0, max)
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
  mode = 'home'; room = seat = null; history.replaceState(null, '', '/');
  app.innerHTML = `<main><div class="top"><span class="d">${t('Hola', 'Hi')}, ${esc(me.name)}</span>${langBtn()}<button class="q" data-a="logout">${t('Salir', 'Sign out')}</button></div>
  <form class="panel" data-f="join"><h2>${t("Entrar a una sala", "Join a room")}</h2><div class="row"><input id="code" class="code" maxlength="4" placeholder="${t('Código', 'Code')}" aria-label="${t('Código de la sala', 'Room code')}" autocomplete="off"><button>${t('Entrar', 'Join')}</button></div></form>
  <form class="panel" data-f="create"><h2>${t('Crear una sala', 'Create a room')}</h2>${rulesHtml(+(store.get('rule') || 0))}<div class="row">${speedHtml(+(store.get('speed') || 1))}</div>
  <label class="chk"><input type="checkbox" id="play" checked>${t("Yo también juego con tabla", "I am playing a tabla too")}</label><button class="wide mt">${t('Crear sala', 'Create room')}</button></form>
  <div class="panel"><h2>${t('Puntos', 'Points')}</h2><div class="tabs"><button data-a="board" data-m="1" aria-pressed="true">${t('Este mes', 'This month')}</button><button data-a="board" data-m="" aria-pressed="false">${t("Desde siempre", "All time")}</button></div><div id="board"></div>
  <p class="sm">${t("Jugar da 1 punto. Ganar da los puntos de la regla, más 1 por cada otro jugador. Gritar ¡Lotería! sin tenerla quita 1.", "Playing earns 1 point. Winning earns the points for that rule, plus 1 for every other player. Calling ¡Lotería! without having it costs 1.")}</p></div>
  <div class="panel"><h2>${t('Partidas', 'Games')}</h2><div id="hist"></div></div><p class="mt"><a class="btn q wide" href="/tablas.pdf" target="_blank">${t("Tablas para imprimir", "Printable tablas")}</a></p></main>`;
  loadBoard(true); loadHist();
};
const loadBoard = m => run(async () => { const { rows } = await ask('board', { month: m }); if ($('#board')) $('#board').innerHTML = boardHtml(rows); });
const loadHist = () => run(async () => {
  const { games } = await ask('history'); if (!$('#hist')) return;
  $('#hist').innerHTML = games.length ? games.map(g => {
    const w = g.results.filter(r => r.won), day = new Date(g.ended).toLocaleString(t('es-MX', 'en-US'), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<div class="game"><div><b>${w.length ? t('Ganó ', 'Winner: ') + esc(names(w)) : t('Sin ganador', 'No winner')}</b><br><span class="sm">${esc(day)}. ${RN()[g.rule]}, ${g.cards} ${t('cartas', 'cards')}.<br>${g.results.map(r => `${esc(r.name)} ${r.points > 0 ? '+' : ''}${r.points}`).join(', ')}</span></div>${g.host === me.id ? `<button class="q" data-a="void" data-id="${g.id}">${t('Borrar', 'Delete')}</button>` : ''}</div>`;
  }).join('') : t("<p>Aquí saldrán las partidas terminadas.</p>", "<p>Finished games will show up here.</p>");
});

// ---------- room ----------
const enterRoom = r => { seat = r.me; wanted = ''; spoken = drawn = -1; shownK = -1; shownEnd = null; history.replaceState(null, '', '/j/' + r.code); wake(); if (room) paintRoom(); };
const roomShell = () => {
  mode = 'room';
  app.innerHTML = `<main class="room"><aside class="panel" id="side"><h2>${t('Jugadores', 'Players')}</h2><ul class="race" id="race"></ul></aside><div><div class="play"><div class="top"><button class="d code2" data-a="invite" aria-label="${t('Sala', 'Room')} ${esc(room.code)}. ${t('Ver código QR', 'Show QR code')}"><span>${esc(room.code)}</span><svg viewBox="0 0 21 21" aria-hidden="true"><path fill="currentColor" d="M0 0h9v9H0zM2 2v5h5V2zM12 0h9v9h-9zM14 2v5h5V2zM0 12h9v9H0zM2 14v5h5v-5zM3 3h3v3H3zM15 3h3v3h-3zM3 15h3v3H3zM12 12h3v3h-3zM18 12h3v3h-3zM15 15h3v3h-3zM12 18h3v3h-3zM18 18h3v3h-3z" fill-rule="evenodd"/></svg></button><button class="q" data-a="invite" id="inv" aria-label="${t('Invitar', 'Invite')}">${both(t('Invitar', 'Invite'), icon('<circle cx="9" cy="8" r="4"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/>'))}</button><button class="q" data-a="voice" id="voz"></button>${fxBtn()}${langBtn()}<button class="q" data-a="leave" aria-label="${t('Salir', 'Leave')}">${both(t('Salir', 'Leave'), icon('<path d="M6 6l12 12M18 6L6 18"/>'))}</button></div>
  <div id="lobby"></div>
  <div id="now" class="panel"><div id="cur"></div><div><div class="prog"><i></i></div><h2 id="nm" aria-live="polite"></h2><p id="rid"></p><div id="past"></div></div></div>
  <ul class="race strip" id="strip" aria-label="${t('Jugadores', 'Players')}"></ul>
  <div class="info"><span id="tn"></span><span id="rl"></span></div><div id="fit"><div id="tabla"></div></div>
  <div class="acts"><button class="q" data-a="markers" id="mk"></button><button class="lot" data-a="claim" id="lot">¡Lotería!</button><button class="q" id="pz"></button></div></div>
  <div class="panel" id="ctl"></div>
  <div class="panel" id="people"><div id="inroom"><h2>${t('En la sala', 'In the room')}</h2><div class="who" id="who"></div></div><div id="host2"></div></div></div></main>`;
};
const set = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };
const nowPlaying = () => {
  const k = room.k, x = room.called[k - 1];
  period = SPEEDS[room.speed] * 1000; target = Date.now() + room.left;
  if (k === shownK) return; shownK = k;
  set($('#cur'), k ? svg(x) : BACK);
  $('#past').innerHTML = room.called.slice(Math.max(0, k - 6), Math.max(0, k - 1)).reverse().map(svg).join('');
  if (k) callCard(k, x);
};
const callCard = (k, x) => { if (spoken >= 0 && k > spoken && room.status !== 'ended') say(room.speed ? ['n' + x, 'r' + x] : ['n' + x], card(x).name + (room.speed ? '. ' + card(x).line : '')); spoken = k; };
const paintRoom = () => {
  if (mode !== 'room' || !$('#lobby')) roomShell();
  const host = room.host === me.id, st = room.status, live = st !== 'lobby' && st !== 'ended', hostOn = room.players.find(p => p.id === room.host)?.on;
  if (st === 'lobby' || st === 'countdown') { spoken = 0; shownK = -1; } else if (spoken < 0) spoken = room.k;
  paintVoice();
  $('#now').hidden = st === 'lobby';
  set($('#lobby'), st !== 'lobby' ? '' : `<div class="panel"><h2>${t("Invita a tus amigos", "Invite your friends")}</h2>${inviteHtml()}</div>
    <div class="panel">${host ? `${rulesHtml(room.rule)}<div class="row">${speedHtml(room.speed)}</div><label class="chk"><input type="checkbox" id="play"${room.players.some(p => p.id === me.id) ? ' checked' : ''}>${t("Yo también juego con tabla", "I am playing a tabla too")}</label><button class="wide mt" data-a="start">${t('Empezar', 'Start')}</button><button type="button" class="q wide mt" data-a="shuffle">${t('Barajar', 'Shuffle')}</button>` : `<h2>${RN()[room.rule]}</h2><p>${RH()[room.rule]}</p><p>${t("Esperando a que empiece la partida.", "Waiting for the game to start.")}</p>`}</div>`);
  if (st !== 'lobby') {
    nowPlaying(); const x = room.called[room.k - 1];
    $('#nm').textContent = st === 'countdown' ? t('¡Prepárense!', 'Get ready!') : room.k ? card(x).name : t("Sin cartas", "No cards");
    $('#rid').textContent = st === 'paused' ? t("En pausa.", "Paused.") : room.k === DECK ? t("Última carta. ", "Last card. ") + card(x).line : room.k ? card(x).line : '';
  }
  // tabla
  $('#tabla').hidden = $('#lot').hidden = !seat; $('#rl').textContent = RN()[room.rule];
  $('#tn').textContent = seat ? 'Tabla ' + pad(seat.tabla) : t("Sin tabla", "No tabla");
  if (seat && drawn !== seat.tabla) {
    drawn = seat.tabla;
    $('#tabla').innerHTML = tablaFor(seat.tabla).map((c, i) => `<button data-a="mark" data-i="${i}" class="${seat.marks[i] ? 'on' : ''}" aria-pressed="${!!seat.marks[i]}" aria-label="${card(c).name}">${svg(c)}<span class="mk">${markerSvg(me.marker, i)}</span></button>`).join('');
  }
  $('#mk').hidden = !seat; set($('#mk'), `${markerSvg(me.marker)}<span>${t('Ficha', 'Marker')}</span>`);
  $('.play').classList.toggle('one', st !== 'lobby' && !!seat); 
  const pz = $('#pz'); pz.hidden = !(host && (st === 'playing' || st === 'paused')); pz.dataset.a = st === 'paused' ? 'go' : 'pause'; pz.textContent = st === 'paused' ? t('Seguir', 'Resume') : t('Pausa', 'Pause');
  $('#lot').textContent = st === 'lobby' ? t("Cambiar tabla", "New tabla") : '¡Lotería!'; $('#lot').dataset.a = st === 'lobby' ? 'swap' : 'claim';
  $('#lot').disabled = st === 'ended';
  // organizer
  $('#ctl').hidden = !(host && live) && !(st === 'ended');
  set($('#ctl'), host && live ? `<h2>${t('Organizar', 'Host controls')}</h2><div class="row">${st === 'paused' ? `<button data-a="go">${t('Seguir', 'Resume')}</button>` : `<button data-a="pause">${t('Pausa', 'Pause')}</button>`}<button class="q" data-a="next">${t('Siguiente', 'Next')}</button><button class="q" data-a="shuffle">${t('Barajar', 'Shuffle')}</button></div>
    <details class="mt"><summary>${t("Ganó alguien sin celular", "Someone without a phone won")}</summary><p class="sm">${t("Para tablas impresas o mandiles. Revisa la tabla y dale los puntos.", "For printed tablas or aprons. Check the tabla and give them the points.")}</p>
    <form class="say mt" data-f="check"><input id="ctab" inputmode="numeric" maxlength="4" placeholder="${t('Número de tabla', 'Tabla number')}" aria-label="${t('Número de tabla', 'Tabla number')}"><button class="q">${t('Verificar', 'Check')}</button></form><p id="cres" role="status"></p>
    <form class="say mt" data-f="award"><input id="wname" maxlength="20" placeholder="${t('Nombre de quien ganó', 'Winner name')}" aria-label="${t('Nombre de quien ganó', 'Winner name')}" autocomplete="off"><button>${t('Dar victoria', 'Give the win')}</button></form></details>
    <button class="q wide mt" data-a="stop">${t("Terminar sin ganador", "End with no winner")}</button>`
    : st === 'ended' ? `<h2>${t("Partida terminada", "Game over")}</h2><div class="row"><button class="q" data-a="result">${t("Ver resultado", "See results")}</button>${host ? `<button data-a="again">${t('Otra ronda', 'Another round')}</button>` : ''}</div>` : '');
  set($('#who'), room.players.map(p => `<span class="${p.on ? '' : 'off'}">${esc(p.name)}${p.id === room.host ? t(" (organiza)", " (host)") : ''}</span>`).join('') || t("Nadie con tabla todavía.", "Nobody has a tabla yet."));
  set($('#host2'), !host && hostOn === false ? `<button class="q mt" data-a="takeover">${t('Organizar yo', 'Take over as host')}</button>` : '');
  const race = live && room.players.length ? raceHtml(60) : '';
  $('main').classList.toggle('racing', !!race); $('#inroom').hidden = !!race; $('#people').hidden = !!race && (host || hostOn !== false);
  set($('#race'), race); set($('#strip'), race);
  if (st === 'ended' && room.end && shownEnd !== room.end) { if (!shownEnd) { showEnd(); if (room.end.winners.length) announce(room.end.winners); } shownEnd = room.end; }
  if (st !== 'ended') { if (shownEnd && dlg.open) dlg.close(); shownEnd = null; }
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
  $('#th').textContent = k ? `${k} ${t('de', 'of')} ${DECK}. ${RN()[room.rule]}` : RN()[room.rule];
  needQr(() => mode === 'tv' && paintTv());
  if (st === 'lobby' || !k) {
    shownK = -1; spoken = 0;
    set($('#stage'), `<div class="big">${qrImg()}</div><div><p>${t('Escanea para jugar, o entra a', 'Scan to play, or go to')} ${esc(location.host)} ${t('con el código', 'and enter')}</p><div class="d">${esc(room.code)}</div><p class="sm"></p><div class="who">${room.players.map(p => `<span class="${p.on ? '' : 'off'}">${esc(p.name)}</span>`).join('')}</div></div>`);
  } else {
    set($('#stage'), `<div class="big">${svg(x)}</div><div><div class="prog"><i></i></div><p id="tvr"></p><div class="join">${qrImg()}<div><span>${t('Escanea para entrar', 'Scan to join')}</span><div class="d">${esc(room.code)}</div><div class="past">${room.called.slice(Math.max(0, k - 6), k - 1).reverse().map(svg).join('')}</div></div></div><ul class="race" id="tvp"></ul></div>`);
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
      shownEnd = room.end; const w = room.end.winners, col = ['#e2186c', '#19a89d', '#1668b0', '#23935a', '#f3722c'];
      $('#tw').innerHTML = `<div class="tvwin">${w.length ? [...Array(40).keys()].map(i => `<i class="cf" style="left:${i * 2.5}%;background:${col[i % 5]};animation-duration:${3 + i * 7 % 5 * .6}s;animation-delay:-${i * 13 % 40 / 8}s"></i>`).join('') : ''}<h1>${w.length ? '¡Lotería!' : t('Nadie ganó', 'Nobody won')}</h1><div class="d">${esc(names(w))}</div>${w.length && room.end.scored ? `<p>+${w[0].points} ${t('puntos', 'points')}</p>` : ''}<p id="top"></p><button data-a="again">${t('Otra ronda', 'Another round')}</button></div>`;
      $('#tw button').focus({ preventScroll: true });
      if (w.length) announce(w);
      run(async () => { const { rows } = await ask('board', { month: true }); if ($('#top') && rows.length) $('#top').textContent = t("Este mes: ", "This month: ") + rows.slice(0, 5).map((r, i) => `${i + 1}. ${r.name} ${r.points}`).join('   '); });
    }
  } else { $('#tw').innerHTML = ''; shownEnd = null; }
};

// ---------- actions ----------
const twice = (b, q = t('¿Seguro?', 'Sure?')) => { if (b.dataset.sure) return true; const o = b.innerHTML; b.dataset.sure = 1; b.innerHTML = q; setTimeout(() => { if (b.isConnected) { b.innerHTML = o; delete b.dataset.sure; } }, 3000); return false; };
const A = {
  lang: async () => {
    useLang(lang === 'en' ? 'es' : 'en');
    if (mode === 'login') showLogin(); else if (mode === 'home') showHome(); else if (mode === 'tvstart') showTvStart();
    else { const s = spoken; mode = ''; shownK = drawn = -1; if (isTv) { shownEnd = null; paintTv(); } else paintRoom(); spoken = s; }
    await ask('lang', { lang });
  },
  logout: async () => { await ask('logout', { token: store.get('token') }); store.set('token', null); me = null; showLogin(); },
  board: b => { b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); loadBoard(!!b.dataset.m); },
  void: async b => { if (!twice(b)) return; await ask('void', { id: +b.dataset.id }); loadHist(); loadBoard($('.tabs [aria-pressed=true]').dataset.m === '1'); },
  markers: () => {
    dlg.innerHTML = `<h2>${t('¿Con qué marcas tu tabla?', 'What do you mark with?')}</h2><div class="picks">${Object.entries(MARKERS).map(([id, m]) => `<button class="q" data-a="marker" data-id="${id}" aria-pressed="${id === (me.marker || 'bean')}">${markerSvg(id)}<span>${t(m[0], m[1])}</span></button>`).join('')}</div><button class="q wide mt" data-a="close">${t('Cerrar', 'Close')}</button>`;
    dlg.showModal();
  },
  marker: async b => {
    await ask('marker', { marker: b.dataset.id }); me.marker = b.dataset.id; dlg.close();
    document.querySelectorAll('#tabla .mk').forEach((x, i) => { x.innerHTML = markerSvg(me.marker, i); }); paintRoom();
  },
  invite: () => { dlg.innerHTML = `<h2>${t('Invitar a la sala', 'Invite to room')} ${esc(room.code)}</h2><div id="dqr">${qrImg()}</div>${inviteHtml()}<button class="q wide mt" data-a="close">${t('Cerrar', 'Close')}</button>`; dlg.showModal(); needQr(() => { if ($('#dqr')) $('#dqr').innerHTML = qrImg(); }); },
  share: () => navigator.share({ text: invite() }).catch(() => {}),
  copy: async () => { try { await navigator.clipboard.writeText(link('/j/')); toast(t("Enlace copiado", "Link copied")); } catch { toast(link('/j/')); } },
  close: () => dlg.close(), result: () => showEnd(),
  fx: b => { sounds = !sounds; store.set('fx', sounds ? '1' : '0'); b.innerHTML = fxInner(); b.setAttribute('aria-label', fxText()); if (!sounds) winFx.pause(); ding(); },
  voice: () => {
    const pair = clips[lang + 'm'] && clips[lang + 'f'], now = speaks() ? who() : '0';
    voice = pair ? { 0: 'm', m: 'f', f: '0' }[now] : now === '0' ? 'm' : '0';
    store.set('voz', voice); if (voice === '0') hush(); else say(['on'], t('Voz activada', 'Voice on')); paintVoice();
  },
  leave: async b => { if (room.status !== 'lobby' && room.status !== 'ended' && !twice(b, both(t('¿Seguro?', 'Sure?'), '?'))) return toast(t('Toca otra vez para salir.', 'Tap again to leave.')); await ask('leave'); hush(); winFx.pause(); room = null; lock?.release?.(); showHome(); },
  swap: async () => { seat = (await ask('swap')).me; paintRoom(); },
  start: () => ask('start'), pause: () => ask('pause'), go: () => ask('go'), next: () => ask('next'), takeover: () => ask('takeover'),
  again: async () => { await ask('again'); if (dlg.open) dlg.close(); },
  // During a game shuffling starts over, so it asks first.
  shuffle: b => (room.status === 'lobby' || twice(b, t('¿Empezar de nuevo?', 'Start over?'))) && ask('shuffle'),
  stop: b => twice(b) && ask('stop'),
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
  create: async () => { const o = { rule: rule(), speed: +$('#speed').value, play: $('#play').checked }; store.set('rule', o.rule); store.set('speed', o.speed); enterRoom(await ask('create', o)); },
  check: async () => { const s = $('#ctab').value.trim(); if (!/^\d{1,4}$/.test(s)) return toast(t("Escribe el número de la tabla.", "Enter the tabla number.")); const { at } = await ask('check', { tabla: +s }); $('#cres').textContent = at ? `${t('Sí ganó, con la carta', 'Yes, it won with card')} ${at}: ${card(room.called[at - 1]).name}.` : t("Todavía no gana.", "Not a winner yet."); },
  award: () => ask('award', { name: $('#wname').value }),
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
  if (e.target.name === 'rule' || e.target.id === 'speed') run(() => ask('settings', { rule: rule(), speed: +$('#speed').value }));
  if (e.target.id === 'play') run(async () => { seat = (await ask('seat', { play: e.target.checked })).me; paintRoom(); });
});

loadClips();
// ---------- connection ----------
const arrive = async () => { if (wanted) { try { return enterRoom(await ask('join', { code: wanted })); } catch (e) { wanted = ''; toast(e.message); } } showHome(); };
socket.on('room', r => {
  const was = room?.code === r.code ? room.status : ''; room = r; target = Date.now() + r.left;
  if (r.status !== 'ended' && was === 'ended') winFx.pause();
  if (r.status === 'ended' && r.end?.winners.length && (was === 'playing' || was === 'paused')) cheer();
  if (isTv) { if (mode === 'tv' || wanted) paintTv(); } else if (me && seat !== undefined && (mode === 'room' || r.code)) paintRoom();
  if (r.status === 'countdown' && was !== 'countdown') scrollTo(0, 0);
});
socket.on('shuffled', () => { mixing = Date.now() + 1500; hush(); if (loud()) cue('shuffle'); overlay(); });
socket.on('me', m => { seat = m; drawn = -1; if (mode === 'room') paintRoom(); });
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
