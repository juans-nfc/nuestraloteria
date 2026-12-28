import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createApp } from '../server.js';
import { tablaFor, missing } from '../public/game.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function boot(opt) {
  const app = createApp({ unit: 20, tieMs: 150, lastMs: 100, ...opt });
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
  assert.equal((await b.ask('start')).error, 'Only the host can do that.');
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
  // next round gives new seats, and the record can be removed by its host only
  await a.ask('again'); await wait(20);
  assert.equal(b.room.status, 'lobby'); assert.ok(b.seat.marks.every(x => !x));
  const id = (await a.ask('history')).games[0].id;
  assert.ok((await b.ask('void', { id })).error); assert.ok((await a.ask('void', { id })).ok);
  assert.equal((await a.ask('board', {})).rows.length, 0);
  await stop();
});

test('ties share the win; solo games give no points; host can award a win', async () => {
  const { app, join, stop } = await boot();
  const a = await join('Ana'), b = await join('Beto');
  const { code } = await a.ask('create', { speed: 3, rule: 3 }); await b.ask('join', { code }); await a.ask('start');
  while (a.room.k < 54) await a.ask('next');
  for (const s of [a, b]) for (let i = 0; i < 16; i++) await s.ask('mark', { i, on: true });
  await a.ask('claim'); await b.ask('claim'); await wait(250);
  assert.equal(a.room.end.winners.length, 2);
  await b.ask('leave'); await a.ask('leave');
  await a.ask('create', { speed: 3, rule: 0 }); await a.ask('start'); await a.ask('stop');
  assert.equal(a.room.end.scored, false);
  await a.ask('again'); await a.ask('start'); await a.ask('award', { name: 'Tía Lupe' });
  assert.equal(a.room.end.winners[0].name, 'Tía Lupe');
  const c = await join('tia lupe');           // claiming the name keeps its points
  assert.equal((await c.ask('board', {})).rows.find(r => r.id === c.login.player.id).points, 7);
  await stop();
});

test('sign-in: PIN, access key, language and restart', async () => {
  const file = `/tmp/lot-${process.pid}.db`;
  let x = await boot({ dbFile: file, accessCode: 'familia' });
  let s = await x.join();
  assert.ok((await s.ask('login', { name: 'Ana', pin: '1234' })).error);
  const ok = await s.ask('login', { name: 'Ana', pin: '1234', access: 'familia' });
  assert.ok(ok.token); await s.ask('lang', { lang: 'en' });
  assert.match((await s.ask('login', { name: 'ANA', pin: '9999' })).error, /PIN/);
  const { code } = await s.ask('create', { speed: 3, rule: 0 }); await s.ask('start');
  await x.stop();
  x = await boot({ dbFile: file, accessCode: 'familia' }); s = await x.join();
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
