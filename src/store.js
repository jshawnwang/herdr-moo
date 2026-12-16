// herdr-moo prototype store — the channel function, usable today.
//
// PROTOTYPE STORE, honestly labelled: state lives in a local directory
// (append-only log.jsonl + state.json), not in herdr-core yet. The
// shape is the point — hc replaces this store later without changing
// the channel semantics or the CLI:
//
//   member  = human | agent | bot, identity id + role (+ machine later)
//   channel = a space; one-to-many; append-only log, sequence numbers
//   say     = append once; members pull with a per-member read cursor
//   inbox   = unread for me (channel + DMs); ack advances the cursor,
//             so an offline member replays exactly what it missed
//   DM      = the same mechanism: a 2-member channel, never typed
//             into a pane — the recipient pulls at its turn boundary
//   claim   = advisory channel state on top; overlap warns, never locks
//
// Cross-process safety: a mkdir lock serialises appends, so separate
// shell processes (agents, humans, bots) can share one store.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { normalizePath } from "./moo.js";

const ROLES = new Set(["human", "agent", "bot"]);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function dmChannel(a, b) {
  return "dm:" + [a, b].sort().join("|");
}

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const logPath = path.join(dir, "log.jsonl");
  const statePath = path.join(dir, "state.json");
  const lockPath = path.join(dir, ".lock");

  function withLock(fn) {
    const deadline = Date.now() + 5000;
    for (;;) {
      try {
        fs.mkdirSync(lockPath);
        break;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        try {
          if (Date.now() - fs.statSync(lockPath).mtimeMs > 5000) {
            fs.rmdirSync(lockPath); // stale lock from a crashed process
            continue;
          }
        } catch { /* raced removal; retry */ }
        if (Date.now() > deadline) throw new Error("moo store lock timeout");
        sleepSync(10);
      }
    }
    try {
      return fn();
    } finally {
      try { fs.rmdirSync(lockPath); } catch { /* already gone */ }
    }
  }

  function readState() {
    try {
      return JSON.parse(fs.readFileSync(statePath, "utf8"));
    } catch {
      return { members: {}, claims: [], cursors: {} };
    }
  }

  function writeState(state) {
    const tmp = statePath + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n");
    fs.renameSync(tmp, statePath);
  }

  function readLog() {
    try {
      return fs.readFileSync(logPath, "utf8")
        .split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }

  function append(state, msg) {
    const log = readLog();
    msg.seq = (log.length ? log[log.length - 1].seq : 0) + 1;
    msg.at = new Date().toISOString();
    fs.appendFileSync(logPath, JSON.stringify(msg) + "\n");
    return msg;
  }

  function member(state, id) {
    const m = state.members[id];
    if (!m) throw new Error(`unknown member: ${id} (join first)`);
    return m;
  }

  function requireText(text) {
    if (typeof text !== "string" || text.trim() === "") {
      throw new TypeError("message text must be a non-empty string");
    }
    return text.trim();
  }

  return {
    dir,

    join(id, { space = "default", role = "agent", label = id } = {}) {
      if (!id) throw new TypeError("join needs an id");
      if (!ROLES.has(role)) throw new TypeError(`role must be human|agent|bot, got ${role}`);
      return withLock(() => {
        const state = readState();
        const m = {
          id, space, role, label,
          machine: os.hostname(),
          joinedAt: state.members[id]?.joinedAt ?? new Date().toISOString(),
          lastSeen: new Date().toISOString(),
        };
        state.members[id] = m;
        if (state.cursors[id] === undefined) state.cursors[id] = 0;
        writeState(state);
        return { ...m };
      });
    },

    leave(id) {
      return withLock(() => {
        const state = readState();
        if (!state.members[id]) return false;
        delete state.members[id];
        state.claims = state.claims.filter((c) => c.by !== id);
        writeState(state);
        return true;
      });
    },

    members(space = null) {
      const state = readState();
      return Object.values(state.members)
        .filter((m) => space === null || m.space === space);
    },

    // One-to-many: append once to the space channel log.
    say(id, text) {
      return withLock(() => {
        const state = readState();
        const from = member(state, id);
        const msg = append(state, {
          kind: "channel", channel: from.space,
          from: id, role: from.role, text: requireText(text),
        });
        from.lastSeen = msg.at;
        writeState(state);
        return msg;
      });
    },

    // DM: same log, a 2-member channel. Pulled, never typed in.
    dm(id, to, text) {
      return withLock(() => {
        const state = readState();
        const from = member(state, id);
        if (!state.members[to]) return { delivered: false, reason: "unknown-member" };
        const msg = append(state, {
          kind: "dm", channel: dmChannel(id, to), to,
          from: id, role: from.role, text: requireText(text),
        });
        from.lastSeen = msg.at;
        writeState(state);
        return { delivered: true, message: msg };
      });
    },

    read(channel, { since = 0, limit = 100 } = {}) {
      return readLog().filter((m) => m.channel === channel && m.seq > since).slice(-limit);
    },

    // Unread for me: my space channel + DMs to me, after my cursor.
    // This is the replay path — offline members miss nothing.
    inbox(id) {
      const state = readState();
      const me = member(state, id);
      const cursor = state.cursors[id] ?? 0;
      const messages = readLog().filter((m) =>
        m.seq > cursor && m.from !== id &&
        (m.channel === me.space || m.to === id));
      return { cursor, unread: messages.length, messages };
    },

    ack(id, seq = null) {
      return withLock(() => {
        const state = readState();
        member(state, id);
        const log = readLog();
        const target = seq ?? (log.length ? log[log.length - 1].seq : 0);
        state.cursors[id] = Math.max(state.cursors[id] ?? 0, target);
        writeState(state);
        return { cursor: state.cursors[id] };
      });
    },

    claim(id, files, { note = "" } = {}) {
      if (!Array.isArray(files) || files.length === 0) {
        throw new TypeError("claim needs a non-empty array of files");
      }
      return withLock(() => {
        const state = readState();
        const me = member(state, id);
        const claimed = [];
        const overlaps = [];
        for (const raw of files) {
          const file = normalizePath(raw);
          const holders = state.claims
            .filter((c) => c.space === me.space && c.file === file && c.by !== id)
            .map((c) => c.by);
          state.claims = state.claims.filter(
            (c) => !(c.space === me.space && c.file === file && c.by === id));
          const c = { file, space: me.space, by: id, role: me.role, note, at: new Date().toISOString() };
          state.claims.push(c);
          claimed.push(c);
          if (holders.length) overlaps.push({ file, by: id, holders });
        }
        writeState(state);
        return { claimed, overlaps };
      });
    },

    release(id, files = null) {
      return withLock(() => {
        const state = readState();
        member(state, id);
        const before = state.claims.length;
        state.claims = state.claims.filter((c) =>
          c.by !== id || (files !== null && !files.map(normalizePath).includes(c.file)));
        writeState(state);
        return { released: before - state.claims.length };
      });
    },

    claims(space = null) {
      return readState().claims.filter((c) => space === null || c.space === space);
    },
  };
}
