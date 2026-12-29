import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createApp } from '../server.js';
import { tablaFor, missing, wonAt } from '../public/game.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function boot(opt) {
  const app = createApp({ countMs: 0, unit: 20, lastMs: 100, ...opt });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + app.server.address().port, socks = [];
  const join = async (name, lang = 'es') => {
    const s = io(url, { transports: ['websocket'], forceNew: true, auth: { lang } }); socks.push(s);
    s.on('room', r => s.room = r); s.on('me', m => s.seat = m);
    s.ask = (ev, d = {}) => new Promise(r => s.emit(ev, d, r));
    if (name) s.login = await s.ask('login', { name, pin: '1234' });
    return s;
  };
  return { app, url, join, stop: async () => { socks.forEach(s => s.close()); await app.close(); } };
}

test('full game: calling, marking, false claim, winner, points', async () => {
  const { app, join, stop } = await boot();
  const a = await join('Ana'), b = await join('Beto', 'en'), tv = await join();
  const { code, me } = await a.ask('create', { speed: 0, rule: 3 }); a.seat = me;
  b.seat = (await b.ask('join', { code })).me;
  assert.ok((await tv.ask('watch', { code })).ok);
  assert.equal((await b.ask('start')).error, 'Solo quien organiza puede hacer eso.');
  assert.ok((await a.ask('start')).ok);
  await wait(30);
  assert.ok(!('deck' in b.room) && b.room.called.length <= 2, 'the deck order is never sent');
  assert.deepEqual((await b.ask('claim')).won, false);
  const t = tablaFor(a.seat.tabla), miss = t.findIndex(c => !a.room.called.includes(c));
  assert.match((await a.ask('mark', { i: miss, on: true })).error, /todavía no sale/);
  while (a.room.k < 54) await a.ask('next');
  await a.ask('pause');
  for (let i = 0; i < 16; i++) assert.ok((await a.ask('mark', { i, on: true })).ok);
  assert.equal((await a.ask('claim')).won, true);
  await wait(250);
  assert.equal(tv.room.status, 'ended');
  const { rows } = await b.ask('board', {});
  assert.deepEqual(rows.map(r => [r.name, r.points, r.wins]), [['Ana', 12, 1], ['Beto', 0, 0]]);
  assert.deepEqual(await a.ask('stats'), { ok: true, games: 1, wins: 1 }); assert.deepEqual(await b.ask('stats'), { ok: true, games: 1, wins: 0 });
  // next round gives new seats, and the record can be removed by its host only
  await a.ask('again'); await wait(20);
  assert.equal(b.room.status, 'lobby'); assert.ok(b.seat.marks.every(x => !x));
  const id = (await a.ask('history')).games[0].id;
  assert.ok((await b.ask('void', { id })).error); assert.ok((await a.ask('void', { id })).ok);
  assert.equal((await a.ask('board', {})).rows.length, 0);
  await stop();
});

test('the first call is the only winner; solo games give no points; host can award a win', async () => {
  const { app, join, stop } = await boot();
  const a = await join('Ana'), b = await join('Beto');
  const { code } = await a.ask('create', { speed: 3, rule: 3 }); await b.ask('join', { code }); await a.ask('start');
  while (a.room.k < 54) await a.ask('next');
  for (const s of [a, b]) for (let i = 0; i < 16; i++) await s.ask('mark', { i, on: true });
  assert.equal((await b.ask('claim')).won, true); assert.match((await a.ask('claim')).error, /Beto cantó primero/);
  assert.deepEqual(a.room.end.winners.map(w => w.name), ['Beto']);
  await b.ask('leave'); await a.ask('leave');
  await a.ask('create', { speed: 3, rule: 0 }); await a.ask('start'); await a.ask('stop');
  assert.equal(a.room.end.scored, false);
  await a.ask('again'); await a.ask('start'); await a.ask('award', { name: 'Tía Lupe' });
  assert.equal(a.room.end.winners[0].name, 'Tía Lupe');
  const c = await join('tia lupe');           // claiming the name keeps its points
  assert.equal((await a.ask('board', {})).rows.find(r => r.id === c.login.player.id).points, 7);
  await stop();
});

test('sign-in: PIN, language and restart', async () => {
  const file = `/tmp/lot-${process.pid}.db`;
  let x = await boot({ dbFile: file });
  let s = await x.join();
  assert.ok((await s.ask('login', { name: 'Ana', pin: '12' })).error);
  const ok = await s.ask('login', { name: 'Ana', pin: '1234' });
  assert.ok(ok.token); await s.ask('lang', { lang: 'en' });
  assert.match((await s.ask('login', { name: 'ANA', pin: '9999' })).error, /PIN/);
  const { code } = await s.ask('create', { speed: 3, rule: 0 }); await s.ask('start');
  await x.stop();
  x = await boot({ dbFile: file }); s = await x.join();
  assert.equal((await s.ask('resume', { token: ok.token })).player.lang, 'en');
  assert.ok((await s.ask('join', { code })).me);
  assert.equal(s.room.status, 'paused'); assert.equal(s.room.k, 1);
  const r = await fetch(x.url + '/../server.js'); assert.equal(r.status, 404);
  const r2 = await fetch(x.url + '/%2e%2e%2fserver.js'); assert.equal(r2.status, 404);
  await x.stop();
});

test('the TV can start, pause, resume, advance and replay, but not award or change rules', async () => {
  const { join, stop } = await boot({ unit: 1000 });
  const a = await join('Ana'), b = await join('Beto'), tv = await join(), other = await join();
  const { code } = await a.ask('create', { speed: 3, rule: 0 }); await b.ask('join', { code });
  assert.ok((await tv.ask('start')).error, 'not before opening the room');
  await tv.ask('watch', { code });
  assert.ok((await tv.ask('start')).ok); assert.equal(a.room.k, 1);
  await tv.ask('pause'); assert.equal(a.room.status, 'paused');
  await tv.ask('next'); assert.equal(a.room.k, 2); assert.equal(a.room.status, 'paused');
  await tv.ask('go'); assert.equal(a.room.status, 'playing');
  await tv.ask('again'); assert.equal(a.room.status, 'playing', 'cannot wipe a running game');
  for (const [ev, d] of [['award', { name: 'Beto' }], ['settings', { rule: 3 }], ['stop', {}]]) assert.ok((await tv.ask(ev, d)).error, ev);
  assert.ok((await other.ask('pause')).error); assert.ok((await b.ask('pause')).error);
  await a.ask('stop'); await tv.ask('again'); assert.equal(a.room.status, 'lobby'); assert.equal(a.room.players.length, 2);
  await stop();
});

test('markers are saved per player, and an older database is upgraded', async () => {
  const file = `/tmp/lot-m-${process.pid}.db`, { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE players(id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, pin TEXT, created INTEGER NOT NULL, lang TEXT); INSERT INTO players VALUES('p1','Ana','ana',NULL,1,'es')");
  old.close();
  const { join, stop } = await boot({ dbFile: file }), a = await join('Ana');
  assert.equal(a.login.player.id, 'p1'); assert.equal(a.login.player.marker, null);
  assert.ok((await a.ask('marker', { marker: 'corn' })).ok);
  for (const marker of ['<b>', 'constructor', 5, null]) assert.ok((await a.ask('marker', { marker })).error);
  assert.equal((await a.ask('resume', { token: a.login.token })).player.marker, 'corn');
  await stop();
});

test('everyone sees how many each player marked and how many they need', async () => {
  const on = (...c) => Array.from({ length: 16 }, (_, i) => c.includes(i));
  assert.equal(missing(on(), 0), 4); assert.equal(missing(on(0, 5, 10), 0), 1); assert.equal(missing(on(0, 3, 12, 15), 1), 0); assert.equal(missing(on(0, 5), 3), 14);
  const { join, stop } = await boot({ unit: 1000, lastMs: 60000 });
  const a = await join('Ana'), b = await join('Beto');
  const { code } = await a.ask('create', { speed: 3, rule: 3 }); await b.ask('join', { code }); await a.ask('start'); await a.ask('pause');
  while (a.room.k < 54) await a.ask('next');
  await b.ask('mark', { i: 0, on: true }); await b.ask('mark', { i: 1, on: true }); await b.ask('mark', { i: 1, on: false }); await wait(30);
  const p = a.room.players.find(x => x.name === 'Beto');
  assert.deepEqual([p.marks, p.need], [1, 15]);
  await stop();
});

test('recorded voice: only existing files are listed, and ranges work for Safari', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs'), { LINES } = await import('../voice.js');
  const dir = `/tmp/lot-v-${process.pid}`, l = LINES.find(x => x.set === 'esm' && x.key === 'n0');
  assert.equal(LINES.length, 4 * (54 * 2 + 3)); assert.ok(LINES.every(x => x.text.length > 1));
  mkdirSync(`${dir}/${l.voice}`, { recursive: true }); writeFileSync(`${dir}/${l.file}`, '0123456789');
  const { url, stop } = await boot({ voiceDir: dir });
  assert.deepEqual(await (await fetch(url + '/voice/index.json')).json(), { esm: { n0: l.file } });
  const r = await fetch(`${url}/voice/${l.file}`, { headers: { Range: 'bytes=0-1' } });
  assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 0-1/10'); assert.equal(await r.text(), '01');
  assert.equal(await (await fetch(`${url}/voice/${l.file}`)).text(), '0123456789');
  assert.equal((await fetch(`${url}/voice/${l.file}`, { headers: { Range: 'bytes=50-' } })).status, 416);
  for (const p of ['/voice/x/y.mp3', '/voice/%2e%2e/loteria.db', '/voice/es-MX-JorgeNeural/%2e%2e%2f%2e%2e%2floteria.db']) assert.equal((await fetch(url + p)).status, 404);
  await stop();
});

test('tablas are different and the first one to complete is alone', async t => {
  const { app, join, stop } = await boot({ unit: 1000 }); t.after(stop);
  const all = []; for (let i = 0; i < 9; i++) all.push(await join('Jugador ' + i));
  const [a, ...rest] = all, { code } = await a.ask('create', { speed: 3, rule: 0 });
  for (const s of rest) await s.ask('join', { code });
  for (let round = 0; round < 40; round++) {
    await a.ask('settings', { rule: round % 4 }); await a.ask('start');
    const r = app.rooms.get(code), at = r.players.map(p => wonAt(p.tabla, r.deck, r.rule)).sort((x, y) => x - y);
    assert.ok(at[0] < at[1], `rule ${r.rule}: ${at}`);
    assert.equal(new Set(r.players.map(p => p.tabla)).size, 9); assert.ok(r.players.every(p => p.tabla > 100));
    await a.ask('stop'); await a.ask('again');
  }
});

test('countdown before the first card, and shuffling starts over with clean tablas', async t => {
  const { app, join, stop } = await boot({ unit: 1000, countMs: 200, mixMs: 80, lastMs: 60000 }); t.after(stop);
  const a = await join('Ana'), b = await join('Beto'), { code } = await a.ask('create', { speed: 3, rule: 3 }); await b.ask('join', { code });
  assert.equal(a.room.verse, false); await a.ask('settings', { verse: true }); await wait(10); assert.equal(b.room.verse, true); assert.equal(b.room.rule, 3);
  let mixed = 0; b.on('shuffled', () => mixed++);
  await a.ask('shuffle'); assert.equal(b.room.status, 'lobby');
  assert.ok((await b.ask('shuffle')).error, 'only the host or the TV');
  await a.ask('start'); await wait(10); assert.equal(b.room.status, 'countdown'); assert.equal(b.room.k, 0); assert.ok(b.room.left > 0 && b.room.left > 200 && b.room.left <= 280);
  assert.ok((await b.ask('claim')).error);
  await wait(340); assert.equal(b.room.status, 'playing'); assert.equal(b.room.k, 1);
  await a.ask('pause'); while (a.room.k < 54) await a.ask('next');
  await b.ask('mark', { i: 0, on: true });
  const r = app.rooms.get(code), deck = r.deck, tablas = r.players.map(p => p.tabla);
  await a.ask('shuffle'); await wait(20);
  assert.equal(b.room.status, 'countdown'); assert.equal(b.room.k, 0); assert.notDeepEqual(r.deck, deck);
  assert.deepEqual(r.players.map(p => p.tabla), tablas); assert.ok(b.seat.marks.every(x => !x));
  await wait(340); assert.equal(b.room.k, 1); assert.equal(mixed, 3);
});

test('players choose a tabla: no repeats, kept for the next round, random otherwise', async t => {
  const { app, join, stop } = await boot({ unit: 1000 }); t.after(stop);
  const a = await join('Ana'), b = await join('Beto', 'en'), { code } = await a.ask('create', { speed: 3, rule: 0 }); await b.ask('join', { code });
  const { tablas } = await a.ask('tablas'); assert.equal(new Set(tablas).size, 6); assert.ok(tablas.every(x => x > 100 && x < 10000));
  assert.equal((await a.ask('swap', { tabla: tablas[0] })).me.tabla, tablas[0]);
  assert.equal((await b.ask('swap', { tabla: tablas[0] })).error, 'Alguien más ya escogió esa tabla.');
  for (const tabla of [7, 10000, '500', -1, 1.5, null]) assert.ok((await b.ask('swap', { tabla })).error, String(tabla));
  const before = app.rooms.get(code).players.find(p => p.name === 'Beto').tabla;
  await a.ask('start'); assert.ok((await a.ask('swap', { tabla: tablas[1] })).error);
  await a.ask('stop'); await a.ask('again');
  const now = Object.fromEntries(app.rooms.get(code).players.map(p => [p.name, p.tabla]));
  assert.equal(now.Ana, tablas[0]); assert.notEqual(now.Beto, before);
  assert.notEqual((await a.ask('swap')).me.tabla, tablas[0]);
  assert.equal(app.rooms.get(code).players.find(p => p.name === 'Ana').keep, undefined || false);
});

test('leaving and coming back during a game keeps the same tabla, and it cannot be changed', async t => {
  const { join, stop } = await boot({ unit: 1000 }); t.after(stop);
  const a = await join('Ana'), b = await join('Beto'), { code } = await a.ask('create', { speed: 3, rule: 0 });
  const first = await b.ask('join', { code }); assert.equal(first.fresh, true);
  assert.equal((await b.ask('join', { code })).fresh, false);
  await a.ask('start'); await a.ask('next');
  await b.ask('leave');
  const again = await b.ask('join', { code }); assert.equal(again.me.tabla, first.me.tabla); assert.equal(again.fresh, false);
  const { tablas } = await b.ask('tablas');
  assert.ok((await b.ask('swap', { tabla: tablas[0] })).error); assert.ok((await b.ask('swap')).error);
  const c = await join('Chuy'), late = await c.ask('join', { code });
  assert.equal(late.me, null); assert.equal(late.fresh, false); await wait(20);
  assert.equal(c.room.players.length, 2, 'latecomers watch'); assert.ok(c.room.called.length > 0);
  assert.ok((await c.ask('swap', { tabla: tablas[0] })).error); assert.ok((await c.ask('claim')).error);
  await a.ask('stop'); await a.ask('again'); await wait(20);
  assert.ok(c.seat.tabla > 100); assert.equal(c.room.players.length, 3);
  b.close(); await wait(30);                    // a phone that just went to sleep keeps its seat
  await a.ask('start'); await wait(20); assert.equal(c.room.players.length, 3);
  const b2 = await join('Beto'); assert.ok((await b2.ask('join', { code })).me);
});

test("the organizer's language and caller apply to the whole room", async t => {
  const { join, stop } = await boot({ unit: 1000 }); t.after(stop);
  const a = await join('Ana', 'es'), b = await join('Beto', 'en'), tv = await join(), { code } = await a.ask('create', { speed: 3, rule: 0, who: 'f' });
  await b.ask('join', { code }); await tv.ask('watch', { code }); await wait(20);
  assert.deepEqual([b.room.lang, b.room.who], ['es', 'f']);
  assert.match((await b.ask('start')).error, /Solo quien organiza/);
  assert.ok((await b.ask('sound', { lang: 'en' })).error);
  await a.ask('sound', { lang: 'en' }); await tv.ask('sound', { who: 'm' }); await a.ask('sound', { lang: 'xx', who: 3 }); await wait(20);
  assert.deepEqual([b.room.lang, b.room.who], ['en', 'm']);
});

test('the ranking and history only show people you play with', async t => {
  const { join, stop } = await boot({ unit: 1000 }); t.after(stop);
  const play = async (host, guest) => {
    const { code } = await host.ask('create', { speed: 3, rule: 0 }); await guest.ask('join', { code }); await host.ask('start'); await host.ask('stop'); return code;
  };
  const a = await join('Ana'), b = await join('Beto'), x = await join('Extra'), y = await join('Yolo');
  const code = await play(a, b); await play(x, y);
  const tv = await join(); assert.ok((await tv.ask('board', { month: true })).error); await tv.ask('watch', { code });
  assert.deepEqual((await tv.ask('board', { month: true })).rows.map(r => r.name).sort(), ['Ana', 'Beto']);
  assert.equal((await a.ask('history')).games.length, 1); assert.equal((await x.ask('history')).games[0].hostName, 'Extra');
  await b.ask('leave'); assert.ok((await b.ask('board', {})).error);
});
