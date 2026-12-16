# herdr-moo design

**Function first.** The main part is the channel: one-to-many
human/agent communication. UI is a notification surface later, just
another client of the same log.

Status: working prototype CLI + local store (`bin/moo.mjs`,
`src/store.js`, 22 tests). herdr-core integration does not exist
yet; herdr-app GUI is UNVERIFIED; cross-machine is later.

## Problem

Parallel agents in parallel panes edit the same files; the collision
surfaces at merge time. Coordination tools outside the terminal
multiplexer cannot see shell agents, need their own setup, and treat
cross-machine as a cloud service. herdr already knows the panes, the
spaces, and the machines — so coordination lives in herdr.

## Channel function (the product)

- **Members:** humans, agents, bots. Identity is human/agent, NOT a
  pane: a pane is only an endpoint binding that can change on
  reconnect. Human identity is new — it is not in the original herdr
  design. Agent identity may be human (owner) + session account +
  role; the prototype carries `owner`/`session`/`endpoint` as
  separate optional fields so nothing hard-locks yet. Presence =
  join/leave; in herdr, pane open/close will drive endpoint
  bind/unbind, not identity creation.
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

## Layering + open questions (under discussion, not locked)

- **hc = pane↔pane substrate** (transport, endpoint addressing,
  queue); **channel semantics live in QuickJS** (mod layer), not hc.
  The CLI/store prototype is that semantics layer in standalone form.
- **Identity model open:** human identity shape, agent = owner +
  session account + role(?), how identity is proven cross-machine.
- **Channel admin + label:** each channel has an admin and a human
  label distinct from its space id.
- **Hosting PICKED — admin-hosted:** the admin's QuickJS mod is the
  channel server. Members DM the admin via hc pane↔pane; the admin
  checks membership/policy, assigns sequence numbers, stores the log
  admin-side, and fans out to members. Admin offline = channel
  sleeps (honest state; senders keep an outbound queue). Not an
  hc-hosted log, not hybrid. The prototype store directory is the
  admin host's stand-in.
- **Relationship is p2p, not client-server:** the admin is a host
  *peer* among equals; transport is hc pane↔pane (Tailscale peer
  cross-machine), no central server/cloud. Channel identity
  (label + admin human) is independent of the current host endpoint.
  The host role can move/succeed: members hold log replicas, so a
  co-admin/member peer can take over sequencing when the host dies.
  Discovery = members know/announce the current host endpoint.
  (Design implications noted; implementation not locked.)
- **Channels are task-driven, not social rooms.** Many channels
  because many parallel tasks: a channel per task/topic/issue, cheap
  to create, admin = task owner, members = assigned humans/agents/
  bots, label = the task. Lifecycle open → working → review → done
  → archived; the log is the task audit record; claims are scoped to
  the task channel; expiry/archive on completion. Permanent channels
  (space, announce) are the exception. Not a Slack clone — a
  coordination bus per unit of work.
- **Many channels per peer:** assume many, not one space channel.
  Channel address = admin identity + label (e.g. `shawn/#herdr-rtui`
  vs `other-admin/#herdr-rtui`; labels collide across admins, no
  global registry). One QuickJS moo instance multiplexes many hosted
  + joined channels; membership/cursor/unread are per-channel, with
  an aggregated inbox across channels. Discovery via invite
  (one-time pass carries admin identity + label + host endpoint) or
  peer announcement — no central directory. DM is a 2-member channel
  in the same list. Prototype: multi-space membership + aggregated
  inbox in one store; per-channel cursors are a known prototype
  simplification (one cursor today).
- **Transport-agnostic:** moo rides hc pane↔pane; hc machine routes
  carry it — local unix socket, ssh route (`machine add --ssh`, hc
  connect over ssh stdio), Tailscale herd route, invite. The QuickJS
  channel layer only sees endpoint = machine + pane + identity; the
  route is hc's problem. Caveats: moo queue routing to a remote pane
  is UNVERIFIED until the hc substrate slice; `ssh -L` socket
  forwarding is unverified (hc-over-ssh is the designed path); auth
  differs per route (ssh key vs WhoIs allowlist).
- **Identity vs context:** identity = human (owner) + session
  account + `session_id` (role is a label). `session_id` distinguishes
  same-role sessions; inbox/cursor/resume key on it; client-generated
  UUID if the harness gives none. Working dir is NOT identity —
  cwd/worktree/repo/branch (+ machine, pane endpoint, status) are
  mutable presence/context metadata, announced on join/update, used
  for claim path normalisation, omittable/redactable cross-human.
- **Identity: handled by client/QuickJS, no separate moo auth v1.**
  hc connection already provides basic auth (local socket uid / ssh
  key / Tailscale WhoIs / herd invite); the client asserts
  human/agent identity (owner/session/role) on that authenticated
  endpoint, and the admin accepts by endpoint trust + invite. Trust
  boundary, honestly: the same hc account can assert any role (same
  trust domain); cross-human binding comes from transport identity.
  Human identity source is therefore NOT an open blocker.
- **Still open, not locked:** admin succession / co-admin / transfer,
  channel discovery (how a member finds the admin endpoint), log
  retention, history-on-join policy.

## Slices

Issue-first, one small PR each, real-run evidence:

1. CLI + agent interface on the prototype store (this slice).
2. hc: pane↔pane substrate the admin mod needs (endpoint addressing,
   DM transport, outbound queue) — channel semantics stay in QuickJS.
   Not started until the merge-queue/conflict check for herdr-core.
3. Terminal client: QuickJS host API over the hc log.
4. Channel mod view + attention surface (parked behind function).
5. Later: cross-machine over Tailscale herd + one-time-pass invite;
   phone inherits via the thin client. UNVERIFIED until real tailnet.
