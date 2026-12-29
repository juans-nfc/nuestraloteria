import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const nameKey = n => n.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const sha = t => createHash('sha256').update(t).digest('hex');
const hashPin = (pin, salt = randomBytes(16).toString('hex')) => salt + ':' + scryptSync(pin, salt, 32).toString('hex');
const checkPin = (pin, stored) => {
  const [salt, h] = stored.split(':');
  return timingSafeEqual(Buffer.from(h, 'hex'), scryptSync(pin, salt, 32));
};

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, pin TEXT, created INTEGER NOT NULL, lang TEXT);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS games(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, ended INTEGER NOT NULL, rule INTEGER NOT NULL, cards INTEGER NOT NULL, host TEXT NOT NULL, by_host INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS results(game INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, player TEXT NOT NULL REFERENCES players(id), won INTEGER NOT NULL, points INTEGER NOT NULL, PRIMARY KEY(game, player));
    CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS games_ended ON games(ended);
  `);
  // Databases made before players could choose a marker
  if (!db.prepare('PRAGMA table_info(players)').all().some(c => c.name === 'marker')) db.exec('ALTER TABLE players ADD COLUMN marker TEXT');
  db.exec("UPDATE players SET marker = 'check' WHERE marker = 'arrow'"); // the check replaced an arrow
  const q = {
    byKey: db.prepare('SELECT * FROM players WHERE key = ?'),
    add: db.prepare('INSERT INTO players(id, name, key, pin, created) VALUES(?,?,?,?,?)'),
    claim: db.prepare('UPDATE players SET pin = ? WHERE id = ?'),
    lang: db.prepare('UPDATE players SET lang = ? WHERE id = ?'),
    marker: db.prepare('UPDATE players SET marker = ? WHERE id = ?'),
    addSession: db.prepare('INSERT INTO sessions VALUES(?,?,?)'),
    session: db.prepare('SELECT p.id, p.name, p.lang, p.marker FROM sessions s JOIN players p ON p.id = s.player WHERE s.token = ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    addGame: db.prepare('INSERT INTO games(code, ended, rule, cards, host, by_host) VALUES(?,?,?,?,?,?)'),
    addResult: db.prepare('INSERT INTO results VALUES(?,?,?,?)'),
    board: db.prepare(`SELECT p.id, p.name, SUM(r.points) points, COUNT(*) games, SUM(r.won) wins
      FROM results r JOIN players p ON p.id = r.player JOIN games g ON g.id = r.game
      WHERE g.ended >= ? AND r.player IN (SELECT value FROM json_each(?)) GROUP BY p.id ORDER BY points DESC, wins DESC, games ASC, p.name LIMIT 100`),
    stats: db.prepare('SELECT COUNT(*) games, COALESCE(SUM(won), 0) wins FROM results WHERE player = ?'),
    games: db.prepare('SELECT g.*, p.name host_name FROM games g LEFT JOIN players p ON p.id = g.host WHERE g.host = ?1 OR g.id IN (SELECT game FROM results WHERE player = ?1) ORDER BY g.id DESC LIMIT 40'),
    results: db.prepare('SELECT r.*, p.name FROM results r JOIN players p ON p.id = r.player WHERE r.game = ? ORDER BY r.won DESC, r.points DESC, p.name'),
    game: db.prepare('SELECT * FROM games WHERE id = ?'),
    dropGame: db.prepare('DELETE FROM games WHERE id = ?'),
    saveRoom: db.prepare('INSERT INTO rooms VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET json = excluded.json, updated = excluded.updated'),
    dropRoom: db.prepare('DELETE FROM rooms WHERE code = ?'),
    rooms: db.prepare('SELECT * FROM rooms')
  };
  const newPlayer = (name, pin) => {
    const p = { id: randomUUID(), name };
    q.add.run(p.id, name, nameKey(name), pin ? hashPin(pin) : null, Date.now());
    return p;
  };
  return {
    find: name => q.byKey.get(nameKey(name)),
    // Signs in, or signs up when the name is new. A name the host typed in has no PIN until its owner claims it.
    login(name, pin) {
      let p = q.byKey.get(nameKey(name));
      if (!p) p = newPlayer(name, pin);
      else if (!p.pin) q.claim.run(hashPin(pin), p.id);
      else if (!checkPin(pin, p.pin)) return null;
      const token = randomBytes(32).toString('base64url');
      q.addSession.run(sha(token), p.id, Date.now());
      return { token, player: { id: p.id, name: p.name, lang: p.lang || null, marker: p.marker || null } };
    },
    resume: token => { const p = q.session.get(sha(token)); return p ? { ...p } : null; },
    setLang: (id, lang) => q.lang.run(lang, id),
    setMarker: (id, m) => q.marker.run(m, id),
    logout: token => q.dropSession.run(sha(token)),
    ensure(name) { const p = q.byKey.get(nameKey(name)); return p ? { id: p.id, name: p.name } : newPlayer(name); },
    saveGame(g, results) {
      db.exec('BEGIN');
      try {
        const id = Number(q.addGame.run(g.code, Date.now(), g.rule, g.cards, g.host, g.byHost ? 1 : 0).lastInsertRowid);
        for (const r of results) q.addResult.run(id, r.id, r.won ? 1 : 0, r.points);
        db.exec('COMMIT');
        return id;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    board: (since, ids) => q.board.all(since, JSON.stringify(ids)).map(r => ({ ...r })),
    stats: id => ({ ...q.stats.get(id) }),
    history: id => q.games.all(id).map(g => ({
      id: g.id, ended: g.ended, rule: g.rule, cards: g.cards, host: g.host, hostName: g.host_name, byHost: !!g.by_host,
      results: q.results.all(g.id).map(r => ({ name: r.name, won: !!r.won, points: r.points }))
    })),
    game: id => q.game.get(id),
    dropGame: id => q.dropGame.run(id),
    saveRoom: (code, json) => q.saveRoom.run(code, json, Date.now()),
    dropRoom: code => q.dropRoom.run(code),
    rooms: () => q.rooms.all(),
    close: () => db.close()
  };
}
