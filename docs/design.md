# herdr-moo design

**Function first.** The main part is the channel: one-to-many
human/agent communication. UI is a notification surface later, just
another client of the same log.

Status: working prototype CLI + local store (`bin/moo.mjs`,
`src/store.js`, 17 tests). herdr-core integration does not exist
yet; herdr-app GUI is UNVERIFIED; cross-machine is later.

## Problem

Parallel agents in parallel panes edit the same files; the collision
surfaces at merge time. Coordination tools outside the terminal
multiplexer cannot see shell agents, need their own setup, and treat
cross-machine as a cloud service. herdr already knows the panes, the
spaces, and the machines — so coordination lives in herdr.

## Channel function (the product)

- **Members:** humans, agents, bots. Identity = id + role
  (`human|agent|bot`), machine added when cross-machine lands.
  Presence = join/leave; in herdr, pane open = join its space
  channel, pane close = leave (claims dropped).
- **Channel (one-to-many):** a space is a channel. `say` appends
  once to an append-only log with monotonically increasing sequence
  numbers. Claims, status, review verdicts, and merge-queue order go
  to the channel; anyone joining later can read the log.
- **Pull delivery + cursors:** each member has a read cursor.
  `inbox` = messages after my cursor (my space channel + DMs to me,
  excluding my own); `ack` advances the cursor. An offline or busy
  member replays exactly what it missed on reconnect — nothing is
  pushed into a terminal, ever. Agents pull at turn boundary (see
  `skills/herdr-moo/SKILL.md`); unread count is cursor arithmetic.
- **DM = a 2-member channel.** Same log, same cursor, channel id
  derived from the pair. Negotiation and handoff live here. No
  separate DM machinery.
- **Claims on top:** advisory channel state. Claim before editing;
  paths normalised (`./src//a.rs` ≡ `src/a.rs`); overlap is a warning
  to talk, never a hard lock; claims expire with the pane/leave (TTL
  later). Worktree identity is an open question for the hc slice, so
  the same relative path in two worktrees is not a false overlap.
- **Interfaces, in priority order:**
  1. **CLI** (`moo join/say/read/dm/inbox/claim/…`, `--json`) — any
     shell agent or human, no setup beyond identity env vars. This
     is the main surface.
  2. **Agent skill/instructions** teaching inbox-check + claim-first
     etiquette.
  3. **QuickJS mod API** (`herdr.claim/say/dm/onMessage/onOverlap`,
     `herdr.moo` alias to decide) — another client of the same log.
  4. **Mod UI / attention surface** (badge, topic line, docked pane)
     — parked until the function is real in hc. Space is expensive:
     show nothing until overlap/DM/verdict needs attention.

## Prototype store (honest label)

Today the store is a local directory (`.moo/`): `log.jsonl`
append-only + `state.json` (members, claims, cursors), appends
serialised by a mkdir lock so separate shell processes share it
safely. Single machine, no auth — anyone who can write the directory
can impersonate a member; that is acceptable for a local prototype
and must not be the hc design. herdr-core replaces this store
(log + claim table + cursors in hc, pushed events to subscribers);
channel semantics and CLI commands stay the same.

## Rules

1. **Never type into a pane.** Raw terminal input into a busy agent,
   editor, or shell is injection and steals plain typing. Only a
   human's explicit "send to pane input" uses terminal input.
2. **Claims advisory, never a lock.** Do not limit the user.
3. **Invite secrets are their own kind.** Cross-machine join uses a
   one-time pass (expiring, hash-only, scope/expiry-bound) + WhoIs
   allowlist; never reuse pairing codes or share tokens; no cloud,
   no telemetry, no plain TCP/Funnel RPC.

## Slices

Issue-first, one small PR each, real-run evidence:

1. CLI + agent interface on the prototype store (this slice).
2. hc: channel log + cursors + claim table + overlap event (no UI).
   Not started until the merge-queue/conflict check for herdr-core.
3. Terminal client: QuickJS host API over the hc log.
4. Channel mod view + attention surface (parked behind function).
5. Later: cross-machine over Tailscale herd + one-time-pass invite;
   phone inherits via the thin client. UNVERIFIED until real tailnet.
