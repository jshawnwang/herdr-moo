# herdr-moo design

Status: design sketch + in-process prototype (`src/moo.js`).
herdr-core integration does not exist yet; herdr-app GUI is
UNVERIFIED; cross-machine is later. Nothing here is a shipped claim.

## Problem

Parallel agents in parallel panes edit the same files. The collision
is discovered at merge time, when it is most expensive. Coordination
tools that live outside the terminal multiplexer cannot see shell
agents, need their own setup, and treat cross-machine as a cloud
service.

herdr already knows the panes, the spaces, and the machines. So
coordination lives in herdr: presence is the pane, a space is a
channel, and the client is just a mod.

## Shape

- **DM (1×1):** pane ↔ pane. Negotiation, handoff offers.
- **Channel (multi):** a space is a channel by default; every pane in
  it is a member. Join/leave = pane open/close. Claims, status,
  review verdicts, and merge-queue order go to the channel;
  negotiation goes to DM.
- **herdr-core stores truth:** claims, messages, members, and the
  per-pane queue live in hc, so the channel survives a client restart
  and every client (terminal UI, GUI app, phone) sees the same state.
  The mod is view + API only.
- **Same mod package, both clients:** the mod should run in the GUI
  app and in a terminal-first client alike. GUI behaviour is
  UNVERIFIED until actually run there.
- **Cross-machine, later:** a channel spanning machines over a
  Tailscale herd, joined with a one-time invite pass (expiring,
  hash-only storage, bound to scope and expiry) plus a WhoIs
  allowlist. No cloud, no telemetry. Invite tokens are their own
  secret kind — never reused from pairing codes or share tokens.

## Rules

1. **DM is never raw terminal input.** Typing into a busy agent,
   editor, or shell is injection and steals plain typing. Delivery is
   an hc message queue per pane, rendered by the mod, opt-in per pane
   (mute must exist), with sender identity (pane, and later machine)
   attached. Only a human's explicit "send to pane input" action uses
   terminal input.
2. **Claims are advisory, never a hard lock.** A claim expires with
   the pane (or by TTL), paths are normalised so `./src//a.rs` and
   `src/a.rs` are the same claim, and overlap is a warning event —
   never a block. Do not limit the user to make the design tidy.
3. **Space is expensive.** The default surface shows nothing until
   something needs attention (overlap, a DM, a verdict). Richer views
   are opt-in. (Exact default surface is still an open design pick.)

## Core model (prototype: `src/moo.js`)

- `join(paneId, {space, label, acceptDm})` / `leave(paneId)` —
  presence. Leaving drops the pane's claims and queue.
- `claim(paneId, files, {note, ttlMs})` → `{claimed, overlaps}` where
  each overlap is `{file, paneId, holders}`. Re-claiming your own
  file is not an overlap. Both sides keep their claim.
- `release(paneId, files?)`, `claims()` — claim table reads.
- `say(paneId, text)` — channel message: appended to the space log,
  queued for every other member of the space.
- `dm(from, to, text)` → `{delivered, message?}` or
  `{delivered: false, reason: "unknown-pane" | "dm-muted"}`.
- `inbox(paneId)` (peek) / `drain(paneId)` (take) — per-pane queue.
- `onOverlap(fn)` / `onMessage(fn)` — in-process events; in hc these
  become pushed events to subscribed clients.

Path normalisation is lexical (`.`/`..`/duplicate separators) and
rejects paths that escape their root. Real hc claims also need a
worktree identity, so the same relative path in two worktrees is not
a false overlap — open question for the hc slice.

## Proposed QuickJS host API (sketch only, not wired up)

```js
herdr.claim(["src/loader.rs"], { note: "fixing the parser" });
herdr.say("queue: agent-1, then agent-2");
herdr.dm(paneId, "you take api/, I take page/");
herdr.onOverlap((peer, files) => { /* warn, negotiate */ });
herdr.onMessage((msg) => { /* render in the mod */ });
```

`herdr.moo` is a possible friendly alias for the same surface
(`herdr.moo.claim(...)` — moo). Bots such as a merge-queue or a
reviewer should be ordinary user mods, about ten lines each, not
built-in machinery.

## Slices

Each slice is issue-first, one small PR, with real-run evidence:

1. hc: claim table + overlap event + per-pane message queue (no UI).
2. Terminal client: QuickJS `claim/say/dm/onMessage/onOverlap` host
   API + the picked attention surface.
3. Channel mod view: members, claims, messages, typing.
4. Later: cross-machine channel over Tailscale herd + one-time-pass
   invite; phone inherits through the thin client layer. UNVERIFIED
   until a real tailnet run.
