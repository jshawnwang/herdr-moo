// herdr-moo core prototype — pure JS, no dependencies.
//
// This is the in-process model of the state herdr-core (hc) will own:
// members (panes), advisory file claims, channel messages, and a
// per-pane message queue. It deliberately has no terminal access:
// a DM is queued here and rendered by a mod, never typed into a pane.
//
// Presence is the pane: join() when a pane opens, leave() when it
// closes. A space is a channel: every pane in the space is a member.
// Claims are advisory, never a hard lock — overlap is a warning
// event, and both sides keep their claim.

export function normalizePath(p) {
  if (typeof p !== "string" || p.trim() === "") {
    throw new TypeError("path must be a non-empty string");
  }
  const parts = [];
  for (const seg of p.trim().replace(/\\/g, "/").split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) throw new RangeError(`path escapes its root: ${p}`);
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  if (parts.length === 0) throw new RangeError(`path has no file part: ${p}`);
  return parts.join("/");
}

function requireText(text) {
  if (typeof text !== "string" || text.trim() === "") {
    throw new TypeError("message text must be a non-empty string");
  }
  return text.trim();
}

export function createMoo({ now = () => Date.now() } = {}) {
  const members = new Map(); // paneId -> {paneId, space, label, acceptDm, joinedAt}
  const claims = new Map(); // file -> Map(paneId -> {paneId, file, note, claimedAt, expiresAt})
  const queues = new Map(); // paneId -> [message]
  const log = []; // channel messages, oldest first
  const overlapListeners = new Set();
  const messageListeners = new Set();
  let nextId = 1;

  function prune() {
    const t = now();
    for (const [file, holders] of claims) {
      for (const [paneId, c] of holders) {
        if (c.expiresAt !== null && c.expiresAt <= t) holders.delete(paneId);
      }
      if (holders.size === 0) claims.delete(file);
    }
  }

  function member(paneId) {
    const m = members.get(paneId);
    if (!m) throw new Error(`unknown pane: ${paneId} (join first)`);
    return m;
  }

  function enqueue(paneId, msg) {
    if (!queues.has(paneId)) queues.set(paneId, []);
    queues.get(paneId).push(msg);
    for (const fn of messageListeners) fn(msg);
  }

  return {
    // --- presence -------------------------------------------------
    join(paneId, { space, label = paneId, acceptDm = true } = {}) {
      if (!paneId || !space) throw new TypeError("join needs paneId and space");
      const m = { paneId, space, label, acceptDm, joinedAt: now() };
      members.set(paneId, m);
      if (!queues.has(paneId)) queues.set(paneId, []);
      return { ...m };
    },

    leave(paneId) {
      if (!members.delete(paneId)) return false;
      queues.delete(paneId);
      for (const [file, holders] of claims) {
        holders.delete(paneId);
        if (holders.size === 0) claims.delete(file);
      }
      return true;
    },

    setAcceptDm(paneId, acceptDm) {
      member(paneId).acceptDm = Boolean(acceptDm);
    },

    membersOf(space) {
      return [...members.values()]
        .filter((m) => m.space === space)
        .map((m) => ({ ...m }));
    },

    // --- claims (advisory, never a lock) --------------------------
    claim(paneId, files, { note = "", ttlMs = null } = {}) {
      member(paneId);
      if (!Array.isArray(files) || files.length === 0) {
        throw new TypeError("claim needs a non-empty array of files");
      }
      prune();
      const claimed = [];
      const overlaps = [];
      for (const raw of files) {
        const file = normalizePath(raw);
        if (!claims.has(file)) claims.set(file, new Map());
        const holders = claims.get(file);
        const others = [...holders.keys()].filter((id) => id !== paneId);
        const c = {
          paneId,
          file,
          note,
          claimedAt: now(),
          expiresAt: ttlMs === null ? null : now() + ttlMs,
        };
        holders.set(paneId, c);
        claimed.push({ ...c });
        if (others.length > 0) {
          const event = { file, paneId, holders: others };
          overlaps.push(event);
          for (const fn of overlapListeners) fn(event);
        }
      }
      return { claimed, overlaps };
    },

    release(paneId, files = null) {
      member(paneId);
      let released = 0;
      for (const [file, holders] of claims) {
        if (files !== null && !files.map(normalizePath).includes(file)) continue;
        if (holders.delete(paneId)) released++;
        if (holders.size === 0) claims.delete(file);
      }
      return released;
    },

    claims() {
      prune();
      return [...claims.values()].flatMap((holders) =>
        [...holders.values()].map((c) => ({ ...c })),
      );
    },

    // --- messages ---------------------------------------------------
    // Channel: stored in the log, queued for every other member of
    // the space. Claims/status/queue order belong here.
    say(paneId, text) {
      const from = member(paneId);
      const msg = {
        id: nextId++,
        kind: "channel",
        channel: from.space,
        from: paneId,
        fromLabel: from.label,
        text: requireText(text),
        at: now(),
      };
      log.push(msg);
      for (const m of members.values()) {
        if (m.space === from.space && m.paneId !== paneId) enqueue(m.paneId, msg);
      }
      return { ...msg };
    },

    // DM (1x1): queued for the recipient only, sender identity
    // attached. Never typed into the recipient's terminal.
    dm(fromPaneId, toPaneId, text) {
      const from = member(fromPaneId);
      const to = members.get(toPaneId);
      if (!to) return { delivered: false, reason: "unknown-pane" };
      if (!to.acceptDm) return { delivered: false, reason: "dm-muted" };
      const msg = {
        id: nextId++,
        kind: "dm",
        from: fromPaneId,
        fromLabel: from.label,
        to: toPaneId,
        text: requireText(text),
        at: now(),
      };
      enqueue(toPaneId, msg);
      return { delivered: true, message: { ...msg } };
    },

    channelLog(space) {
      return log.filter((m) => m.channel === space).map((m) => ({ ...m }));
    },

    inbox(paneId) {
      member(paneId);
      return (queues.get(paneId) ?? []).map((m) => ({ ...m }));
    },

    drain(paneId) {
      member(paneId);
      const out = queues.get(paneId) ?? [];
      queues.set(paneId, []);
      return out.map((m) => ({ ...m }));
    },

    // --- events -----------------------------------------------------
    onOverlap(fn) {
      overlapListeners.add(fn);
      return () => overlapListeners.delete(fn);
    },

    onMessage(fn) {
      messageListeners.add(fn);
      return () => messageListeners.delete(fn);
    },
  };
}
