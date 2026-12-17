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
import { randomUUID } from "node:crypto";
import { normalizePath } from "./moo.js";

const ROLES = new Set(["human", "agent", "bot"]);
export const MOO_PROTOCOL = 1;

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
      return { members: {}, claims: [], cursors: {}, channels: {}, channelCursors: {} };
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

    // Identity is human/agent/bot, NOT a pane. A pane is only an
    // endpoint binding (endpoint: pane id) that can change on
    // reconnect. Agent identity may carry owner (the human) +
    // session account + role — exact model still open, see design.md.
    join(id, { space = "default", role = "agent", label = id, owner = null, session = null,
      sessionId = null, endpoint = null, context = null, agent = null } = {}) {
      if (!id) throw new TypeError("join needs an id");
      if (!ROLES.has(role)) throw new TypeError(`role must be human|agent|bot, got ${role}`);
      return withLock(() => {
        const state = readState();
        const prev = state.members[id];
        const spaces = [...new Set([...(prev?.spaces ?? []), space])];
        const m = {
          // Identity: owner(human) + session(account) + sessionId.
          // sessionId distinguishes same-role sessions; inbox/cursor
          // and resume key on it. Client-generated UUID if the
          // harness provides none; stable across rejoin if supplied.
          // Context (cwd/worktree/repo/branch) is NOT identity:
          // mutable presence metadata, may be omitted/redacted.
          id, space, spaces, role, label, owner, session,
          sessionId: sessionId ?? prev?.sessionId ?? randomUUID(),
          endpoint, context: context ?? prev?.context ?? null,
          // Agent info is context/capabilities, not identity:
          // kind (muse|opencode|claude-code|codex|shell|bot),
          // version, model (optional/redactable), capabilities
          // for compat/debug/feature negotiation. Admin can warn
          // on old moo_protocol.
          agent: agent ?? prev?.agent ?? null,
          mooProtocol: MOO_PROTOCOL,
          machine: os.hostname(),
          joinedAt: prev?.joinedAt ?? new Date().toISOString(),
          lastSeen: new Date().toISOString(),
        };
        state.members[id] = m;
        // Admin-hosted channel: first member hosts (admin) unless a
        // channel was created explicitly. In the real design the
        // admin's QuickJS mod is the server (sequencer + fan-out via
        // hc pane-to-pane); this store directory is its stand-in.
        state.channels ??= {};
        if (!state.channels[space]) {
          state.channels[space] = { space, admin: id, label: space, status: "open", createdAt: m.joinedAt };
        }
        // Per-channel read cursors. Legacy global cursor migrates
        // to channels already joined BEFORE this join, so a channel
        // joined later still surfaces ALL history as unread.
        state.channelCursors ??= {};
        state.channelCursors[id] ??= {};
        const legacy = state.cursors?.[id];
        if (legacy) {
          for (const sp of prev?.spaces ?? []) {
            state.channelCursors[id][sp] ??= legacy;
          }
          delete state.cursors[id];
        }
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

    createChannel(id, { space = "default", label = null, forge = null } = {}) {
      return withLock(() => {
        const state = readState();
        state.channels ??= {};
        if (state.channels[space]) return { ...state.channels[space], existed: true };
        // Forge links are generic metadata (github|gitea|...), never
        // GitHub-only. The channel log stays the p2p record; the
        // forge issue/PR is the trace anchor.
        const ch = { space, admin: id, label: label ?? space, status: "open", forge, createdAt: new Date().toISOString() };
        state.channels[space] = ch;
        writeState(state);
        return { ...ch, existed: false };
      });
    },

    channel(space = "default") {
      return readState().channels?.[space] ?? null;
    },

    // Task-driven lifecycle: open -> working -> review -> done ->
    // archived. Only the channel admin (task owner) moves it.
    setStatus(id, space, status) {
      const STATES = ["open", "working", "review", "done", "archived"];
      if (!STATES.includes(status)) throw new TypeError(`status must be ${STATES.join("|")}`);
      return withLock(() => {
        const state = readState();
        const ch = state.channels?.[space];
        if (!ch) throw new Error(`unknown channel: #${space}`);
        if (ch.admin !== id) throw new Error(`only admin ${ch.admin} can set #${space} status`);
        ch.status = status;
        writeState(state);
        return { ...ch };
      });
    },

    // Explicit, privacy-scrubbed export for a forge issue/PR comment
    // on done/archive. NEVER auto-post the raw channel log publicly;
    // a human reviews this summary first.
    exportSummary(space) {
      const state = readState();
      const ch = state.channels?.[space];
      if (!ch) throw new Error(`unknown channel: #${space}`);
      const msgs = readLog().filter((m) => m.channel === space);
      const evidence = msgs.filter((m) => m.evidence)
        .map((m) => `- #${m.seq} ${m.from}: ${m.evidence}`);
      return [
        `## ${ch.label} (${ch.admin}/#${space}) — ${ch.status}`,
        ch.forge ? `Forge: ${ch.forge.forge ?? ""} ${ch.forge.repo ?? ""} issue=${ch.forge.issue ?? "-"} pr=${ch.forge.pr ?? "-"} branch=${ch.forge.branch ?? "-"}` : null,
        ``, `Messages: ${msgs.length}, members: ${Object.values(state.members).filter((m) => (m.spaces ?? []).includes(space)).map((m) => m.id).join(", ") || "-"}`,
        ``, `Evidence:`, ...(evidence.length ? evidence : ["- (none attached)"]),
        ``, `UNVERIFIED: (fill before posting)`,
      ].filter((l) => l !== null).join("\n");
    },

    // Grow a channel (incl. a DM) by adding a member — same channel,
    // no new one. History-on-join DECIDED: ALL history (added member
    // sees the full log from seq 1). shareHistory=false is the
    // explicit restriction (floor cursor at current seq).
    addMember(byId, space, memberId, { shareHistory = true } = {}) {
      return withLock(() => {
        const state = readState();
        const ch = state.channels?.[space];
        if (!ch) throw new Error(`unknown channel: #${space}`);
        if (ch.admin !== byId && ch.coAdmin !== byId) {
          throw new Error(`only admin/co-admin can add members to #${space}`);
        }
        const m = member(state, memberId);
        m.spaces = [...new Set([...(m.spaces ?? [m.space]), space])];
        state.channelCursors ??= {};
        state.channelCursors[memberId] ??= {};
        if (!shareHistory && state.channelCursors[memberId][space] === undefined) {
          const log = readLog();
          state.channelCursors[memberId][space] = log.length ? log[log.length - 1].seq : 0;
        }
        writeState(state);
        return { channel: { ...ch }, member: memberId, shareHistory };
      });
    },

    renameChannel(byId, space, label) {
      return withLock(() => {
        const state = readState();
        const ch = state.channels?.[space];
        if (!ch) throw new Error(`unknown channel: #${space}`);
        if (ch.admin !== byId && ch.coAdmin !== byId) {
          throw new Error(`only admin/co-admin can rename #${space}`);
        }
        ch.label = label;
        writeState(state);
        return { ...ch };
      });
    },

    members(space = null) {
      const state = readState();
      return Object.values(state.members)
        .filter((m) => space === null || m.space === space);
    },

    // One-to-many: append once to the space channel log.
    say(id, text, space = null, { evidence = null } = {}) {
      return withLock(() => {
        const state = readState();
        const from = member(state, id);
        const channel = space ?? from.space;
        if (state.channels?.[channel]?.status === "archived") {
          throw new Error(`#${channel} is archived (task done; log is the audit record)`);
        }
        if (!(from.spaces ?? [from.space]).includes(channel)) {
          throw new Error(`${id} is not a member of #${channel} (join it first)`);
        }
        const msg = append(state, {
          kind: "channel", channel, evidence,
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
        state.channels ??= {};
        const chId = dmChannel(id, to);
        if (!state.channels[chId]) {
          // DM = same channel mechanism. Creator is admin, the other
          // initial member is co-admin successor; both hold replicas.
          // Adding people later grows THIS channel, no new channel.
          state.channels[chId] = { space: chId, admin: id, coAdmin: to,
            label: `dm:${id}+${to}`, status: "open", forge: null,
            createdAt: new Date().toISOString() };
          for (const mid of [id, to]) {
            const mm = state.members[mid];
            mm.spaces = [...new Set([...(mm.spaces ?? [mm.space]), chId])];
          }
        }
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

    // Unread for me: my channels + DMs to me, after each channel's
    // own cursor. Replay path — offline members miss nothing, and
    // acking one channel never hides another channel's history.
    inbox(id) {
      const state = readState();
      const me = member(state, id);
      const mine = new Set(me.spaces ?? [me.space]);
      const cursors = state.channelCursors?.[id] ?? {};
      const messages = readLog().filter((m) =>
        m.seq > (cursors[m.channel] ?? 0) && m.from !== id &&
        (mine.has(m.channel) || m.to === id));
      return { cursors, cursor: Math.max(0, ...Object.values(cursors)), unread: messages.length, messages };
    },

    // Ack advances only the channels/DMs actually shown in inbox
    // (optionally capped at seq), each to its max shown seq.
    ack(id, seq = null) {
      return withLock(() => {
        const state = readState();
        const me = member(state, id);
        const mine = new Set(me.spaces ?? [me.space]);
        state.channelCursors ??= {};
        state.channelCursors[id] ??= {};
        const cursors = state.channelCursors[id];
        for (const m of readLog()) {
          if (m.from === id) continue;
          if (!mine.has(m.channel) && m.to !== id) continue;
          if (seq !== null && m.seq > seq) continue;
          if (m.seq > (cursors[m.channel] ?? 0)) cursors[m.channel] = m.seq;
        }
        writeState(state);
        return { cursors, cursor: Math.max(0, ...Object.values(cursors)) };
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
