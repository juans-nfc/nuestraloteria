import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { openDb } from './db.js';
import { LINES, recorded } from './voice.js';
import { MARKERS } from './public/markers.js';
import { DECK, SPEEDS, RULES, WIN_POINTS, PLAY_POINTS, FALSE_CLAIM, MAX_FALSE, shuffle, tablaFor, winningCells, wonAt, missing } from './public/game.js';

const PUB = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg' };
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const ROOM_LIFE = 12 * 3600e3;
const AWAY = 3 * 60e3; // a phone that just locked its screen keeps its seat when the game starts

export function createApp({ dbFile = ':memory:', voiceDir = join(dirname(dbFile), 'voice'), accessCode = '', unit = 1000, lastMs = 60000, countMs = 3000, mixMs = 1500 } = {}) {
  const db = openDb(dbFile), rooms = new Map(), timers = new Map(), tries = new Map();

  // ---------- web ----------
  const server = http.createServer(async (req, res) => {
    const headers = {
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; media-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"
    };
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/health') { res.writeHead(200, headers); return res.end('ok'); }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers); return res.end(); }
      if (path === '/voice/lines.json' || path === '/voice/index.json') {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(JSON.stringify(path === '/voice/lines.json' ? LINES : recorded(voiceDir)));
      }
      if (path.startsWith('/voice/')) {
        const m = /^\/voice\/([A-Za-z-]+)\/([0-9a-f]{16}\.mp3)$/.exec(path); if (!m) throw 0;
        const body = await readFile(join(voiceDir, m[1], m[2])), h = { ...headers, 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable' };
        // Safari only plays audio from servers that answer range requests.
        const g = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), a = g ? +g[1] : 0, z = g && g[2] ? Math.min(+g[2], body.length - 1) : body.length - 1;
        if (g && (a > z || a >= body.length)) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${body.length}` }); return res.end(); }
        res.writeHead(g ? 206 : 200, { ...h, 'Content-Length': z - a + 1, ...(g ? { 'Content-Range': `bytes ${a}-${z}/${body.length}` } : {}) });
        return res.end(req.method === 'HEAD' ? undefined : body.subarray(a, z + 1));
      }
      const page = path === '/' || /^\/(j|tv)(\/[A-Za-z]{0,6})?\/?$/.test(path);
      const file = normalize(join(PUB, page ? 'index.html' : path));
      if (!file.startsWith(PUB)) throw 0;
      const body = await readFile(file);
      res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': extname(file) === '.woff2' ? 'max-age=31536000' : 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(404, headers); res.end('No encontrado'); }
  });
  const io = new Server(server, { maxHttpBufferSize: 1e4 });

  // ---------- rooms ----------
  const online = (r, id) => [...(io.sockets.adapter.rooms.get(r.code) || [])].some(s => io.sockets.sockets.get(s)?.data.player?.id === id);
  const tvs = r => [...(io.sockets.adapter.rooms.get(r.code) || [])].filter(s => io.sockets.sockets.get(s)?.data.tv).length;
  const view = r => ({
    code: r.code, lang: r.lang, who: r.who, status: r.status, speed: r.speed, verse: !!r.verse, rule: r.rule, host: r.host, k: r.k, called: r.deck.slice(0, r.k),
    left: r.nextAt ? Math.max(0, r.nextAt - Date.now()) : 0, tvs: tvs(r), end: r.end,
    players: r.players.map(p => ({ id: p.id, name: p.name, tabla: p.tabla, on: online(r, p.id), marks: p.marks.filter(Boolean).length, need: missing(p.marks, r.rule) }))
  });
  const push = r => {
    r.updated = Date.now();
    db.saveRoom(r.code, JSON.stringify(r));
    io.to(r.code).emit('room', view(r));
  };
  const clear = r => { clearTimeout(timers.get(r.code)); timers.delete(r.code); r.nextAt = 0; };
  const later = (r, ms, f) => {
    clear(r); r.nextAt = Date.now() + ms;
    timers.set(r.code, setTimeout(() => { try { f(); } catch (e) { console.error(e); } }, ms));
  };
  // Every tabla in a room is different. Numbers up to 100 are left for the printed tablas.
  const seat = (p, r, want) => {
    const used = new Set(r ? r.players.filter(x => x.id !== p.id).map(x => x.tabla) : []), keep = !!want && !used.has(want);
    let tabla = want; if (!keep) do tabla = randomInt(101, 10000); while (used.has(tabla));
    return { id: p.id, name: p.name, tabla, keep, marks: Array(16).fill(false), bad: 0 };
  };
  // Shuffles until every tabla completes with its own card. With many players or a full card that may not exist, so then only the first one does.
  const deal = r => {
    let good = null;
    for (let n = 0; n < 200; n++) {
      const deck = shuffle(randomInt(2 ** 31)), at = r.players.map(p => wonAt(p.tabla, deck, r.rule)).sort((a, b) => a - b);
      if (new Set(at).size === at.length) return deck;
      if (at[0] !== at[1]) good ||= deck;
    }
    return good || shuffle(randomInt(2 ** 31));
  };
  const mine = (r, id) => { const p = r.players.find(x => x.id === id); return p ? { tabla: p.tabla, marks: p.marks, bad: p.bad } : null; };

  const draw = r => {
    if (r.k >= DECK) return finish(r, []);
    r.k++; r.status = 'playing';
    later(r, r.k === DECK ? lastMs : SPEEDS[r.speed] * unit, () => draw(r));
    push(r);
  };
  // 3, 2, 1 on every screen, then the first card
  const countdown = (r, extra = 0) => {
    r.k = 0;
    if (!countMs) return draw(r);
    r.status = 'countdown'; later(r, countMs + extra, () => draw(r)); push(r);
  };
  // Everyone sees the cards being shuffled first
  const mix = r => { io.to(r.code).emit('shuffled'); countdown(r, countMs ? mixMs : 0); };
  const finish = (r, winners, byHost = false) => {
    clear(r);
    const others = Math.max(0, r.players.length - 1);
    const scored = byHost || r.players.length > 1;
    const res = r.players.map(p => ({ id: p.id, name: p.name, won: false, points: PLAY_POINTS + p.bad * FALSE_CLAIM }));
    for (const w of winners) {
      let x = res.find(y => y.id === w.id);
      if (!x) { x = { id: w.id, name: w.name, won: false, points: PLAY_POINTS }; res.push(x); }
      x.won = true; x.points += WIN_POINTS[r.rule] + (r.players.some(p => p.id === w.id) ? others : r.players.length);
    }
    // A game played alone is practice: it is not saved and gives no points.
    const id = scored && res.length ? db.saveGame({ code: r.code, rule: r.rule, cards: r.k, host: r.host, byHost }, res) : null;
    r.status = 'ended';
    r.end = {
      id, scored, byHost, winners: winners.map(w => ({ ...w, points: res.find(x => x.id === w.id).points })),
      results: res.sort((a, b) => b.won - a.won || b.points - a.points)
    };
    push(r);
  };
  const reset = r => {
    clear(r);
    Object.assign(r, { status: 'lobby', deck: shuffle(randomInt(2 ** 31)), k: 0, end: null });
    // Everyone connected gets a new tabla, including people who arrived after the last game ended.
    const here = new Map();
    for (const id of io.sockets.adapter.rooms.get(r.code) || []) { const d = io.sockets.sockets.get(id)?.data; if (d?.player && !d.tv) here.set(d.player.id, d.player); }
    if (!r.hostPlays) here.delete(r.host);
    // A tabla someone chose stays theirs for the next round; the others get a new one
    const kept = new Map(r.players.filter(p => p.keep).map(p => [p.id, p.tabla]));
    r.players = [];
    for (const p of [...here.values()].sort((a, b) => kept.has(b.id) - kept.has(a.id))) r.players.push(seat(p, r, kept.get(p.id)));
    push(r);
    sendSeats(r);
  };
  const sendSeats = r => { for (const s of io.sockets.adapter.rooms.get(r.code) || []) { const k = io.sockets.sockets.get(s); if (k?.data.player) k.emit('me', mine(r, k.data.player.id)); } };

  // Rooms survive a restart; a running game comes back paused.
  for (const row of db.rooms()) {
    if (Date.now() - row.updated > ROOM_LIFE) { db.dropRoom(row.code); continue; }
    const r = JSON.parse(row.json); r.nextAt = 0; r.lang ||= 'es'; r.who ||= 'm';
    if (['playing', 'claim', 'countdown'].includes(r.status)) r.status = 'paused';
    rooms.set(r.code, r);
  }
  const sweep = setInterval(() => {
    for (const r of rooms.values()) if (Date.now() - r.updated > ROOM_LIFE) { clear(r); rooms.delete(r.code); db.dropRoom(r.code); }
    for (const [k, t] of tries) if (Date.now() > t.until) tries.delete(k);
  }, 600e3);
  sweep.unref();

  // ---------- players ----------
  const limited = (key, max) => {
    const t = tries.get(key);
    if (!t || Date.now() > t.until) { tries.set(key, { n: 1, until: Date.now() + 600e3 }); return false; }
    return ++t.n > max;
  };
  const text = (v, max) => typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, c => c === '\u200d' ? c : ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v < max;

  io.on('connection', s => {
    const ip = String(s.handshake.headers['x-forwarded-for'] || '').split(',').pop().trim() || s.handshake.address;
    const room = () => rooms.get(s.data.code);
    s.data.lang = s.handshake.auth?.lang === 'en' ? 'en' : 'es';
    const tongue = () => room()?.lang || s.data.lang; // inside a room everyone uses the organizer's language
    const say = (es, en) => { const e = new Error(tongue() === 'en' ? en : es); e.user = true; throw e; };
    // Every event answers {ok, ...} or {error}.
    const on = (ev, f, { auth = true, host = false, tv = false } = {}) => s.on(ev, (d, cb) => {
      if (typeof d === 'function') [d, cb] = [{}, d];
      const done = typeof cb === 'function' ? cb : () => {};
      try {
        // The TV screen has no player, but it may run the game it is showing.
        const byTv = tv && s.data.tv && !!room();
        if (auth && !byTv && !s.data.player) say('Primero entra con tu nombre.', "Sign in with your name first.");
        const r = room();
        if (host && !r) say('Esa sala ya no existe.', "That room no longer exists.");
        if (host && !byTv && r.host !== s.data.player.id) say('Solo quien organiza puede hacer eso.', "Only the host can do that.");
        done({ ok: true, ...(f(d && typeof d === 'object' ? d : {}, r) || {}) });
      } catch (e) {
        if (!e.user) console.error(ev, e);
        done({ error: e.user ? e.message : tongue() === 'en' ? 'Something went wrong. Try again.' : 'Algo falló. Inténtalo otra vez.' });
      }
    });
    const leave = drop => {
      const r = room(); if (!r) return;
      s.leave(r.code); s.data.code = null;
      const id = s.data.player?.id;
      if (drop && id) {
        if (r.status === 'lobby' || r.status === 'ended') r.players = r.players.filter(p => p.id !== id);
        if (r.host === id) { const n = r.players.find(p => p.id !== id && online(r, p.id)); if (n) r.host = n.id; }
      }
      push(r);
    };
    const enter = (r, tv) => {
      if (s.data.code && s.data.code !== r.code) leave(false);
      s.data.code = r.code; s.data.tv = !!tv; s.join(r.code);
    };

    on('login', d => {
      const name = text(d.name, 20), pin = String(d.pin ?? '');
      if (name.length < 2) say('Escribe tu nombre, de 2 a 20 letras.', "Enter your name, 2 to 20 letters.");
      if (!/^\d{4}$/.test(pin)) say('El PIN son 4 números.', "The PIN is 4 numbers.");
      if (limited('ip:' + ip, 40) || limited('n:' + name.toLowerCase(), 12)) say('Demasiados intentos. Espera 10 minutos.', "Too many tries. Wait 10 minutes.");
      const old = db.find(name);
      if (!old && accessCode && !rooms.has(String(d.room || '').toUpperCase()) && text(d.access, 40) !== accessCode)
        say('Para crear un jugador nuevo necesitas una invitación o la clave del grupo.', "New players need an invitation or the group key.");
      const x = db.login(name, pin);
      if (!x) say('Ese nombre ya existe y el PIN no coincide.', "That name is taken and the PIN doesn't match.");
      s.data.player = x.player;
      return x;
    }, { auth: false });
    on('resume', d => {
      const p = typeof d.token === 'string' && db.resume(d.token);
      if (!p) say('Entra otra vez.', "Please sign in again.");
      s.data.player = p;
      return { player: p };
    }, { auth: false });
    on('lang', d => {
      s.data.lang = d.lang === 'en' ? 'en' : 'es';
      if (s.data.player) db.setLang(s.data.player.id, s.data.lang);
    }, { auth: false });
    on('marker', d => {
      if (typeof d.marker !== 'string' || !Object.hasOwn(MARKERS, d.marker)) say('Escoge una ficha de la lista.', 'Choose a marker from the list.');
      db.setMarker(s.data.player.id, d.marker);
    });
    on('logout', d => { leave(true); if (typeof d.token === 'string') db.logout(d.token); s.data.player = null; });

    on('create', d => {
      if (!int(d.speed, SPEEDS.length) || !int(d.rule, RULES.length)) say('Revisa las opciones.', "Check the options.");
      if (limited('room:' + s.data.player.id, 20)) say('Ya creaste muchas salas. Espera unos minutos.', "You've created a lot of rooms. Wait a few minutes.");
      let code; do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
      const r = { code, host: s.data.player.id, hostPlays: d.play !== false, lang: (d.lang ?? s.data.lang) === 'en' ? 'en' : 'es', who: d.who === 'f' ? 'f' : 'm', verse: d.verse === true, speed: d.speed, rule: d.rule, status: 'lobby', deck: shuffle(randomInt(2 ** 31)), k: 0, nextAt: 0, players: d.play === false ? [] : [seat(s.data.player)], end: null, updated: Date.now() };
      rooms.set(code, r); enter(r); push(r);
      return { code, me: mine(r, s.data.player.id) };
    });
    on('join', d => {
      const r = rooms.get(String(d.code || '').toUpperCase());
      if (!r) say('No encontramos esa sala. Revisa el código.', "We can't find that room. Check the code.");
      const id = s.data.player.id; let fresh = false;
      if (!r.players.some(p => p.id === id) && r.host !== id && r.status === 'lobby') { // once it starts nobody new sits down
        if (r.players.length >= 60) say('La sala está llena.', "The room is full.");
        r.players.push(seat(s.data.player, r)); fresh = true;
      }
      enter(r); push(r);
      return { code: r.code, me: mine(r, id), fresh };
    });
    on('watch', d => {
      const r = rooms.get(String(d.code || '').toUpperCase());
      if (!r) say('No encontramos esa sala. Revisa el código.', "We can't find that room. Check the code.");
      enter(r, true); push(r);
      return { code: r.code };
    }, { auth: false });
    on('leave', () => leave(true));

    // ---- organizer ----
    const H = { host: true }, HT = { host: true, tv: true };
    on('settings', (d, r) => {
      if (r.status !== 'lobby') say('Las reglas se cambian antes de empezar.', "Rules can only change before the game starts.");
      if (int(d.speed, SPEEDS.length)) r.speed = d.speed;
      if (int(d.rule, RULES.length)) r.rule = d.rule;
      if (typeof d.verse === 'boolean') r.verse = d.verse;
      push(r);
    }, H);
    on('seat', (d, r) => {
      if (r.status !== 'lobby') say('Eso se cambia antes de empezar.', "That can only change before the game starts.");
      const id = s.data.player.id; r.hostPlays = !!d.play;
      r.players = d.play ? (r.players.some(p => p.id === id) ? r.players : [...r.players, seat(s.data.player, r)]) : r.players.filter(p => p.id !== id);
      push(r); return { me: mine(r, id) };
    }, H);
    // Language and caller are the same on every screen; whoever organizes, or the TV, picks them
    on('sound', (d, r) => {
      if (['es', 'en'].includes(d.lang)) r.lang = d.lang;
      if (['m', 'f'].includes(d.who)) r.who = d.who;
      push(r);
    }, HT);
    on('start', (d, r) => { if (r.status !== 'lobby') say('La partida ya empezó.', "The game already started."); r.players = r.players.filter(p => online(r, p.id) || Date.now() - (p.seen || 0) < AWAY); r.deck = deal(r); mix(r); }, HT);
    // Before a game it just mixes the cards. During one it starts over: same tablas, no marks, new order.
    on('shuffle', (d, r) => {
      if (r.status === 'ended') return;
      if (r.status === 'lobby') { r.deck = shuffle(randomInt(2 ** 31)); io.to(r.code).emit('shuffled'); return; }
      clear(r); for (const p of r.players) { p.marks = Array(16).fill(false); p.bad = 0; }
      r.deck = deal(r); sendSeats(r); mix(r);
    }, HT);
    on('pause', (d, r) => { if (r.status !== 'playing') return; clear(r); r.status = 'paused'; push(r); }, HT);
    on('go', (d, r) => { if (r.status !== 'paused') return; draw(r); }, HT);
    on('next', (d, r) => {
      if (!['playing', 'paused'].includes(r.status) || r.k >= DECK) return;
      const paused = r.status === 'paused'; draw(r);
      if (paused) { clear(r); r.status = 'paused'; push(r); }
    }, HT);
    on('stop', (d, r) => { if (['playing', 'paused', 'countdown'].includes(r.status)) finish(r, []); }, H);
    on('again', (d, r) => { if (!s.data.tv || r.status === 'ended') reset(r); }, HT);
    on('check', (d, r) => {
      if (!int(d.tabla, 10000)) say('Escribe el número de la tabla.', "Enter the tabla number.");
      return { at: wonAt(d.tabla, r.deck.slice(0, r.k), r.rule) };
    }, H);
    on('award', (d, r) => {
      if (!['playing', 'paused'].includes(r.status)) say('Primero empieza la partida.', "Start the game first.");
      const name = text(d.name, 20);
      if (name.length < 2) say('Escribe el nombre de quien ganó.', "Enter the winner's name.");
      const p = db.ensure(name);
      finish(r, [{ id: p.id, name: p.name }], true);
    }, H);
    on('takeover', (d, r) => {
      if (!r) say('Esa sala ya no existe.', "That room no longer exists.");
      if (online(r, r.host)) say('Quien organiza sigue en la sala.', "The host is still in the room.");
      r.host = s.data.player.id; push(r);
    });

    // ---- player ----
    // With a number it is a choice, without one it is random
    on('swap', (d, r) => {
      const p = r?.players.find(x => x.id === s.data.player.id);
      if (!p || r.status !== 'lobby') say('La tabla se cambia antes de empezar.', "You can only change your tabla before the game starts.");
      if (d.tabla !== undefined) {
        if (!int(d.tabla, 10000) || d.tabla <= 100) say('Escoge una tabla de la lista.', 'Choose a tabla from the list.');
        if (r.players.some(x => x !== p && x.tabla === d.tabla)) say('Alguien más ya escogió esa tabla.', 'Someone else already chose that tabla.');
      }
      Object.assign(p, seat(p, r, d.tabla)); push(r);
      return { me: mine(r, p.id) };
    });
    on('tablas', (d, r) => {
      if (!r) say('Esa sala ya no existe.', 'That room no longer exists.');
      const used = new Set(r.players.map(p => p.tabla)), out = new Set();
      while (out.size < 6) { const n = randomInt(101, 10000); if (!used.has(n)) out.add(n); }
      return { tablas: [...out] };
    });
    on('mark', (d, r) => {
      const p = r?.players.find(x => x.id === s.data.player.id);
      if (!p || !int(d.i, 16) || !['playing', 'paused'].includes(r.status)) say('Ahora no se puede marcar.', "You can't mark cards right now.");
      if (!p.marks[d.i] && !r.deck.slice(0, r.k).includes(tablaFor(p.tabla)[d.i])) say('Esa carta todavía no sale.', "That card hasn't come up yet.");
      p.marks[d.i] = !!d.on; push(r);
    });
    on('claim', (d, r) => {
      const p = r?.players.find(x => x.id === s.data.player.id);
      if (p && r.status === 'ended' && r.end?.winners.length) say(`${r.end.winners[0].name} cantó primero.`, `${r.end.winners[0].name} called it first.`);
      if (!p || !['playing', 'paused'].includes(r.status)) say('Ahora no se puede cantar lotería.', "You can't call lotería right now.");
      const cells = winningCells(p.marks, r.rule);
      if (!cells) {
        p.bad = Math.min(MAX_FALSE, p.bad + 1);
        return { won: false, bad: p.bad };
      }
      finish(r, [{ id: p.id, name: p.name, tabla: p.tabla, cells }]);
      return { won: true };
    });
    // ---- records ----
    on('board', d => { if (!s.data.player && !room()) say('Entra primero.', "Sign in first."); const n = new Date(); return { rows: db.board(d.month ? new Date(n.getFullYear(), n.getMonth(), 1).getTime() : 0) }; }, { auth: false });
    on('stats', () => db.stats(s.data.player.id));
    on('history', () => ({ games: db.history() }));
    on('void', d => {
      const g = int(d.id, Number.MAX_SAFE_INTEGER) && db.game(d.id);
      if (!g || g.host !== s.data.player.id) say('Solo quien organizó esa partida puede borrarla.', "Only the host of that game can delete it.");
      db.dropGame(d.id);
    });
    s.on('qrcode', async (d, cb) => {
      if (typeof cb !== 'function' || typeof d?.url !== 'string' || d.url.length > 200 || !/^https?:\/\//.test(d.url)) return;
      try { cb({ svg: await QRCode.toDataURL(d.url, { margin: 2, width: 480, color: { dark: '#2a1230', light: '#fff6e0' } }) }); } catch { cb({}); }
    });
    s.on('disconnecting', () => { const r = room(), p = r?.players.find(x => x.id === s.data.player?.id); if (p) p.seen = Date.now(); if (r) setImmediate(() => rooms.has(r.code) && push(r)); });
  });

  return {
    server, io, rooms, db,
    close: () => new Promise(done => { clearInterval(sweep); for (const t of timers.values()) clearTimeout(t); io.close(() => { db.close(); done(); }); })
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 5070;
  const app = createApp({ dbFile: process.env.DB_FILE || './data/loteria.db', accessCode: (process.env.ACCESS_CODE || '').trim() });
  app.server.listen(port, () => console.log(`Nuestra lotería en el puerto ${port}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => app.close().then(() => process.exit(0)));
}
