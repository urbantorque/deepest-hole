/**
 * The weekly World Depth Board (NEXT.md #2): ONE SQLite table (node:sqlite, no dependency).
 *
 * A row per (UTC ISO week, CrazyGames user): the best record of the week (depth, then rebirths),
 * when it was set (ties: earlier first), the latest username, and the last accepted submission
 * (seen_depth / seen_reb / seen_at) for the plausibility checks. Rows older than the kept weeks
 * are deleted (prune), so nothing about a player outlives a fortnight by default.
 * Stored per player: user id, username, depth, rebirths, timestamps. Nothing else.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isoWeek, recentWeekKeys } from './week.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS board (
  week TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  depth INTEGER NOT NULL,
  rebirths INTEGER NOT NULL,
  best_at INTEGER NOT NULL,
  seen_depth INTEGER NOT NULL,
  seen_reb INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (week, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS board_rank ON board (week, depth DESC, rebirths DESC, best_at ASC, user_id ASC);
CREATE INDEX IF NOT EXISTS board_user ON board (user_id, seen_at DESC);
`;

/**
 * @param {{
 *   file: string,
 *   rows?: number,
 *   maxDepth: number,
 *   maxRebirths: number,
 *   recordRateMps: number,
 *   recordSlackM: number,
 *   rebirthEveryS: number,
 * }} opts
 */
export function openBoard(opts) {
  if (opts.file !== ':memory:') mkdirSync(dirname(opts.file), { recursive: true });
  const db = new DatabaseSync(opts.file);
  if (opts.file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  const rowsN = opts.rows ?? 50;

  const qLastSeen = db.prepare('SELECT seen_depth, seen_reb, seen_at FROM board WHERE user_id = ? ORDER BY seen_at DESC LIMIT 1');
  const qCur = db.prepare('SELECT depth, rebirths, best_at FROM board WHERE week = ? AND user_id = ?');
  const qInsert = db.prepare(
    'INSERT INTO board (week, user_id, name, depth, rebirths, best_at, seen_depth, seen_reb, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const qUpdate = db.prepare(
    'UPDATE board SET name = ?, depth = ?, rebirths = ?, best_at = ?, seen_depth = ?, seen_reb = ?, seen_at = ? WHERE week = ? AND user_id = ?',
  );
  const qTop = db.prepare(
    'SELECT user_id, name, depth, rebirths FROM board WHERE week = ? ORDER BY depth DESC, rebirths DESC, best_at ASC, user_id ASC LIMIT ?',
  );
  const qTotal = db.prepare('SELECT COUNT(*) AS n FROM board WHERE week = ?');
  const qAhead = db.prepare(
    `SELECT COUNT(*) AS n FROM board WHERE week = ? AND (
       depth > ? OR (depth = ? AND rebirths > ?) OR (depth = ? AND rebirths = ? AND best_at < ?)
       OR (depth = ? AND rebirths = ? AND best_at = ? AND user_id < ?))`,
  );

  /** Your row this week with its rank, or null. */
  function rankOf(week, userId) {
    const cur = qCur.get(week, userId);
    if (!cur) return null;
    const d = cur.depth;
    const r = cur.rebirths;
    const b = cur.best_at;
    const ahead = qAhead.get(week, d, d, r, d, r, b, d, r, b, userId).n;
    return { rank: Number(ahead) + 1, depth: d, rebirths: r };
  }

  /**
   * Record a submission. Returns { ok: true, best, rank, total, week } or { ok: false, error: 'invalid' | 'implausible', reason }.
   * @param {{ userId: string, name: string, depth: unknown, rebirths: unknown, now: number }} s
   */
  function submit(s) {
    const depth = typeof s.depth === 'number' && Number.isFinite(s.depth) ? Math.floor(s.depth) : NaN;
    const reb = typeof s.rebirths === 'number' && Number.isFinite(s.rebirths) ? s.rebirths : NaN;
    if (!(depth >= 0) || depth > opts.maxDepth) return { ok: false, error: 'invalid', reason: 'depth' };
    if (!Number.isInteger(reb) || reb < 0 || reb > opts.maxRebirths) return { ok: false, error: 'invalid', reason: 'rebirths' };
    const wk = isoWeek(s.now);
    const last = qLastSeen.get(s.userId);
    let seenDepth = depth;
    let seenReb = reb;
    if (last) {
      // No huge jumps since the last accepted submission (any week): a record grows at most
      // recordRateMps per second (+ slack), rebirths by one per rebirthEveryS (+ one).
      const dt = Math.max(0, (s.now - last.seen_at) / 1000);
      if (depth > last.seen_depth + opts.recordRateMps * dt + opts.recordSlackM) return { ok: false, error: 'implausible', reason: 'depth' };
      if (reb > last.seen_reb + 1 + Math.floor(dt / opts.rebirthEveryS)) return { ok: false, error: 'implausible', reason: 'rebirths' };
      // Another device may lag behind: the highest values seen stay the reference.
      seenDepth = Math.max(depth, last.seen_depth);
      seenReb = Math.max(reb, last.seen_reb);
    }
    const cur = qCur.get(wk.key, s.userId);
    if (!cur) {
      qInsert.run(wk.key, s.userId, s.name, depth, reb, s.now, seenDepth, seenReb, s.now);
    } else {
      const better = depth > cur.depth || (depth === cur.depth && reb > cur.rebirths);
      qUpdate.run(
        s.name,
        better ? depth : cur.depth,
        better ? reb : cur.rebirths,
        better ? s.now : cur.best_at,
        seenDepth,
        seenReb,
        s.now,
        wk.key,
        s.userId,
      );
    }
    const you = rankOf(wk.key, s.userId);
    return {
      ok: true,
      week: wk.key,
      best: you ? { depth: you.depth, rebirths: you.rebirths } : { depth, rebirths: reb },
      rank: you ? you.rank : 0,
      total: Number(qTotal.get(wk.key).n),
    };
  }

  /** This week's top rows and, for a signed-in caller, their own rank. */
  function top(nowMs, userId) {
    const wk = isoWeek(nowMs);
    const rows = qTop.all(wk.key, rowsN).map((r, i) => {
      const row = { rank: i + 1, name: r.name, depth: r.depth, rebirths: r.rebirths };
      if (userId && r.user_id === userId) row.you = true;
      return row;
    });
    return {
      week: wk.key,
      endsAt: wk.end,
      total: Number(qTotal.get(wk.key).n),
      top: rows,
      you: userId ? rankOf(wk.key, userId) : null,
    };
  }

  /** Delete rows of weeks older than the last `keepWeeks`. Returns rows deleted. */
  function prune(nowMs, keepWeeks) {
    const keys = recentWeekKeys(nowMs, Math.max(1, keepWeeks));
    const marks = keys.map(() => '?').join(', ');
    const res = db.prepare(`DELETE FROM board WHERE week NOT IN (${marks})`).run(...keys);
    return Number(res.changes);
  }

  return {
    submit,
    top,
    prune,
    close: () => db.close(),
  };
}
