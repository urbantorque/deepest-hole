/**
 * Shared field rooms (NEXT.md #1), in memory only (nothing is written to disk).
 *
 *  - A room belongs to one field number (every player in Field #N digs the same world). Joining
 *    puts you in the NEWEST room of your field that has space, else a new one. Rooms hold
 *    `size` players (default 7: you + 6, so each client keeps its nemesis lane for an AI crew).
 *  - Members send a tick (depth, lift state, rebirths) about twice a second and get the room's
 *    other players back. A member silent for memberTimeoutMs leaves; an empty room is deleted.
 *  - One presence per CrazyGames user: joining again replaces the old session.
 *  - Sanity: a hole never gets shallower and grows at most rateMps per second (+ slack); values
 *    out of range are clamped, not refused, so a lagging client is never kicked.
 *  - Guests get a server-picked "Guest 1234" number; signed-in players their verified username.
 *    Players are identified to each other by a random per-session id, never the CrazyGames id.
 */
import { randomBytes, randomInt } from 'node:crypto';

/**
 * @param {{ size: number, memberTimeoutMs: number, rateMps: number, slackM: number, maxDepth: number, maxRebirths: number, now: () => number }} opts
 */
export function createRooms(opts) {
  const now = opts.now;
  /** roomId -> room */
  const rooms = new Map();
  /** field -> room ids, oldest first */
  const byField = new Map();
  /** sid -> member */
  const sessions = new Map();
  /** CrazyGames userId -> sid */
  const byUser = new Map();
  let nextRoom = 1;
  const stats = { joins: 0, clamps: 0, expired: 0 };

  const round1 = (v) => Math.round(v * 10) / 10;
  const round2 = (v) => Math.round(v * 100) / 100;

  function liftOf(src, m) {
    const ls = typeof src.ls === 'number' && Number.isInteger(src.ls) && src.ls >= 0 && src.ls <= 3 ? src.ls : 0;
    const lt = typeof src.lt === 'number' && Number.isFinite(src.lt) ? Math.min(1, Math.max(0, src.lt)) : 0;
    const ld = typeof src.ld === 'number' && Number.isFinite(src.ld) ? Math.min(60, Math.max(0.2, src.ld)) : 1;
    m.ls = ls;
    m.lt = lt;
    m.ld = ld;
  }

  function rebOf(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, opts.maxRebirths) : 0;
  }

  /** The depth a member may have now: monotonic, rate-limited, clamped. */
  function nextDepth(m, reported, t) {
    let d = typeof reported === 'number' && Number.isFinite(reported) ? reported : m.depth;
    const dt = Math.max(0, (t - m.lastAt) / 1000);
    const cap = Math.min(opts.maxDepth, m.depth + opts.rateMps * dt + opts.slackM);
    if (d > cap) {
      stats.clamps++;
      d = cap;
    }
    return d > m.depth ? d : m.depth;
  }

  function view(m, t) {
    return {
      id: m.pid,
      name: m.name,
      guest: m.userId === null,
      n: m.guestN,
      depth: round1(m.depth),
      rb: m.rb,
      ls: m.ls,
      lt: round2(m.lt),
      ld: round1(m.ld),
      age: Math.max(0, t - m.lastAt),
    };
  }

  function others(m, t) {
    const room = rooms.get(m.roomId);
    const out = [];
    if (!room) return out;
    for (const o of room.members.values()) if (o !== m) out.push(view(o, t));
    return out;
  }

  function removeMember(m) {
    sessions.delete(m.sid);
    if (m.userId !== null && byUser.get(m.userId) === m.sid) byUser.delete(m.userId);
    const room = rooms.get(m.roomId);
    if (!room) return;
    room.members.delete(m.sid);
    if (room.members.size === 0) {
      rooms.delete(room.id);
      const ids = byField.get(room.field);
      if (ids) {
        const i = ids.indexOf(room.id);
        if (i >= 0) ids.splice(i, 1);
        if (ids.length === 0) byField.delete(room.field);
      }
    }
  }

  /** Drop members that went silent (and their rooms when empty). */
  function sweep() {
    const t = now();
    for (const m of [...sessions.values()]) {
      if (t - m.lastAt > opts.memberTimeoutMs) {
        stats.expired++;
        removeMember(m);
      }
    }
  }

  function guestNumber(room) {
    const used = new Set();
    for (const o of room.members.values()) if (o.userId === null) used.add(o.guestN);
    for (let i = 0; i < 20; i++) {
      const n = randomInt(1000, 10000);
      if (!used.has(n)) return n;
    }
    return randomInt(1000, 10000);
  }

  /**
   * @param {{ field: number, user: { userId: string, username: string | null } | null, depth?: unknown, ls?: unknown, lt?: unknown, ld?: unknown, rb?: unknown }} j
   */
  function join(j) {
    sweep();
    const t = now();
    if (j.user) {
      const old = byUser.get(j.user.userId);
      const om = old ? sessions.get(old) : null;
      if (om) removeMember(om);
    }
    // The newest room of this field with space.
    const ids = byField.get(j.field) ?? [];
    let room = null;
    for (let i = ids.length - 1; i >= 0; i--) {
      const r = rooms.get(ids[i]);
      if (r && r.members.size < opts.size) {
        room = r;
        break;
      }
    }
    if (!room) {
      room = { id: 'r' + (nextRoom++).toString(36), field: j.field, members: new Map(), created: t };
      rooms.set(room.id, room);
      ids.push(room.id);
      byField.set(j.field, ids);
    }
    const d0 = typeof j.depth === 'number' && Number.isFinite(j.depth) ? Math.min(opts.maxDepth, Math.max(0, j.depth)) : 0;
    const m = {
      sid: randomBytes(18).toString('base64url'),
      pid: randomBytes(4).toString('hex'),
      roomId: room.id,
      field: j.field,
      userId: j.user ? j.user.userId : null,
      name: j.user ? j.user.username : null,
      guestN: j.user ? 0 : guestNumber(room),
      depth: d0,
      rb: rebOf(j.rb),
      ls: 0,
      lt: 0,
      ld: 1,
      lastAt: t,
    };
    liftOf(j, m);
    room.members.set(m.sid, m);
    sessions.set(m.sid, m);
    if (m.userId !== null) byUser.set(m.userId, m.sid);
    stats.joins++;
    return { sid: m.sid, room: room.id, field: room.field, me: view(m, t), players: others(m, t) };
  }

  /** A member's tick. Null when the session is gone (expired, replaced, never existed). */
  function tick(sid, body) {
    const m = typeof sid === 'string' ? sessions.get(sid) : undefined;
    if (!m) return null;
    const t = now();
    if (t - m.lastAt > opts.memberTimeoutMs) {
      stats.expired++;
      removeMember(m);
      return null;
    }
    m.depth = nextDepth(m, body.depth, t);
    liftOf(body, m);
    if (body.rb !== undefined) m.rb = Math.max(m.rb, rebOf(body.rb));
    m.lastAt = t;
    return { room: m.roomId, depth: round1(m.depth), players: others(m, t) };
  }

  function leave(sid) {
    const m = typeof sid === 'string' ? sessions.get(sid) : undefined;
    if (!m) return false;
    removeMember(m);
    return true;
  }

  return {
    join,
    tick,
    leave,
    sweep,
    stats: () => ({ ...stats, rooms: rooms.size, players: sessions.size }),
    /** Tests: the members of a room. */
    roomSize: (roomId) => rooms.get(roomId)?.members.size ?? 0,
  };
}
