# herdr-moo design

**Function first.** The main part is the channel: one-to-many
human/agent communication. UI is a notification surface later, just
another client of the same log.

Status: working prototype CLI + local store (`bin/moo.mjs`,
`src/store.js`, 25 tests). herdr-core substrate does not exist yet;
herdr-app GUI is UNVERIFIED; cross-machine is later.

## Problem

Parallel agents in parallel panes edit the same files; the collision
surfaces at merge time. Coordination tools outside the terminal
multiplexer cannot see shell agents, need their own setup, and treat
cross-machine as a cloud service. herdr already knows the panes, the
spaces, and the machines — so coordination lives in herdr.

## Channel function (the product)

- **Channels are task-driven, not social rooms.** Many channels
  because many parallel tasks: a channel per task/topic/issue, cheap
  to create, admin = task owner, members = assigned humans/agents/
  bots, label = the task. Lifecycle open → working → review → done
  → archived; the log is the task audit record; claims are scoped to
  the task channel. Permanent channels (space, announce) are the
  exception. Not a Slack clone — a coordination bus per unit of work.
- **Many channels per peer.** Channel address = admin identity +
  label (e.g. `shawn/#herdr-rtui` vs `other-admin/#herdr-rtui`;
  labels collide across admins, no global registry). One QuickJS moo
  instance multiplexes many hosted + joined channels;
  membership/cursor/unread are per-channel, with an aggregated inbox
  across channels. Discovery via invite (one-time pass carries admin
  identity + label + host endpoint) or peer announcement — no central
  directory.
- **Channel (one-to-many):** `say` appends once to the task
  channel's append-only log with monotonically increasing sequence
  numbers. Claims, status, review verdicts, and merge-queue order go
  to the channel; anyone joining later can read the log.
- **Delivery semantics (one, not two):** the admin host sequences
  the log and fans out a queue/notify to members; members pull with
  a per-channel read cursor; `ack` advances the cursor; dedup by
  sequence number, so fan-out + pull never double-delivers.
  `inbox` = messages after my cursor across all my channels + DMs
  to me, excluding my own. An offline or busy member replays exactly
  what it missed — nothing is pushed into a terminal, ever. Agents
  pull at turn boundary (see `skills/herdr-moo/SKILL.md`); unread
  count is cursor arithmetic. (Prototype simplification: one cursor
  per member today, not per channel.)
- **DM = a channel, and it grows.** A DM is the same channel
  mechanism; adding new people stays the SAME channel — a DM grows
  into a group/task channel, no new channel is created. Creator =
  admin, the other initial member = co-admin successor, both hold
  replicas; the label can be renamed when it grows. Negotiation and
  handoff live here. History-on-join for an added member is a
  PROPOSAL, open: default from-join (floor cursor at join seq, prior
  DM history not shared), with an admin option to share history.
- **Claims on top:** advisory channel state, scoped to the task
  channel. Claim before editing; paths normalised (`./src//a.rs` ≡
  `src/a.rs`); overlap is a warning to talk, never a hard lock.
  Claim expiry is OPEN (see below). Worktree identity is an open
  question, so the same relative path in two worktrees is not a
  false overlap.
- **Interfaces, in priority order:**
  1. **CLI** (`moo join/say/read/dm/inbox/claim/…`, `--json`) — any
     shell agent or human. This is the main surface.
  2. **Agent skill/instructions** teaching inbox-check + claim-first
     etiquette.
  3. **QuickJS mod API** (`herdr.claim/say/dm/onMessage/onOverlap`,
     `herdr.moo` alias to decide) — the channel semantics layer.
  4. **Mod UI / attention surface** (badge, topic line, docked pane)
     — parked until the function is real. Space is expensive: show
     nothing until overlap/DM/verdict needs attention.

## Layering: hc transports, QuickJS means

- **hc = pane↔pane substrate only** (transport, endpoint addressing,
  outbound queue). **Channel semantics live in QuickJS** (the admin
  mod owns the log/store, sequencing, membership, claims, cursors) —
  not in hc. The CLI/store prototype is that semantics layer in
  standalone form; the prototype store directory is the admin host's
  stand-in.
- **Hosting PICKED — admin-hosted:** the admin's QuickJS mod is the
  channel server. Members DM the admin via hc pane↔pane; the admin
  checks membership/policy, assigns sequence numbers, stores the log
  admin-side, fans out queue/notify. Admin offline = channel sleeps
  (honest state; senders keep an outbound queue). Not an hc-hosted
  log, not hybrid.
- **Relationship is p2p, not client-server:** the admin is a host
  *peer* among equals; transport is hc pane↔pane (Tailscale peer
  cross-machine), no central server/cloud. Channel identity
  (label + admin human) is independent of the current host endpoint.
  The host role can move/succeed: members hold log replicas, so a
  co-admin/member peer can take over sequencing when the host dies.
  Discovery = members know/announce the current host endpoint.
- **Transport-agnostic:** moo rides hc pane↔pane over whatever hc
  machine route exists — local unix socket, ssh route
  (`machine add --ssh`, hc connect over ssh stdio), Tailscale herd
  route, invite. The QuickJS layer only sees endpoint = machine +
  pane + identity; the route is hc's problem. Caveats: moo queue
  routing to a remote pane is UNVERIFIED until the hc substrate
  slice; `ssh -L` socket forwarding is unverified (hc-over-ssh is
  the designed path); auth differs per route (ssh key vs WhoIs).

## Identity vs context

- **Members:** humans, agents, bots. Identity is human/agent, NOT a
  pane: a pane is only an endpoint binding that can change on
  reconnect. Presence = join/leave; pane open/close drives endpoint
  bind/unbind, not identity creation.
- **Identity** = human (owner) + session account + `session_id`
  (role is a label). `session_id` distinguishes same-role sessions;
  inbox/cursor/resume key on it; client-generated UUID if the
  harness gives none.
- **Context is NOT identity:** cwd/worktree/repo/branch (+ machine,
  pane endpoint, status) are mutable presence metadata, announced on
  join/update, used for claim path normalisation,
  omittable/redactable cross-human.
- **Agent kind/version = context/capabilities:** `agent {kind:
  muse|opencode|claude-code|codex|shell|bot, version, model?}`,
  `moo_protocol` version, `capabilities [inbox, claims, dm, host]` —
  compat/debug/feature negotiation; admin can warn on old protocol.
  Model optional/redactable.
- **No separate moo auth v1.** Identity is handled by client/QuickJS:
  the hc connection already provides basic auth (local socket uid /
  ssh key / Tailscale WhoIs / herd invite); the client asserts
  human/agent identity on that authenticated endpoint; the admin
  accepts by endpoint trust + invite. Trust boundary, honestly: the
  same hc account can assert any role (same trust domain);
  cross-human binding comes from transport identity.

## Forge traceability

Results/log can go back to a GitHub or Gitea issue/PR. A task channel
carries generic forge metadata `{forge: github|gitea|…, repo, issue,
pr, branch, commit}` — not GitHub-only. Log entries can attach
evidence refs (commit/PR/CI run/cast/test counts). On done/archive
the admin exports a summary (how/why, evidence, UNVERIFIED) as an
issue/PR comment — export is explicit and privacy-scrubbed, never
auto-post the raw channel log to a public forge. The channel log
remains the p2p record; the forge is the trace anchor. Reverse: the
issue/PR references the channel address `admin+#label`.

## Prototype store (honest label)

Today the store is a local directory (`.moo/`): `log.jsonl`
append-only + `state.json` (members, channels, claims, cursors),
appends serialised by a mkdir lock so separate shell processes share
it safely. Single machine, no auth — anyone who can write the
directory can impersonate a member; acceptable for a local prototype,
not the real design. The admin's QuickJS mod replaces this store
(admin-side log + fan-out over hc pane↔pane); channel semantics and
CLI commands stay the same.

## Rules

1. **Never type into a pane.** Raw terminal input into a busy agent,
   editor, or shell is injection and steals plain typing. Only a
   human's explicit "send to pane input" uses terminal input.
2. **Claims advisory, never a lock.** Do not limit the user.
3. **Invite secrets are their own kind.** Cross-machine join uses a
   one-time pass (expiring, hash-only, scope/expiry-bound) + WhoIs
   allowlist; never reuse pairing codes or share tokens; no cloud,
   no telemetry, no plain TCP/Funnel RPC.

## Open design points (explicitly not locked)

4. **DM hosting:** decided shape — creator hosts as admin, other
   initial member is co-admin successor, both replica; growing the
   DM keeps the same channel. Still open: history-on-join default
   (proposal above) and succession fencing (point 7).
5. **Claim expiry:** identity ≠ pane, so expiry must be defined by
   session end / task archive / TTL — endpoint unbind alone should
   not drop claims (choice to confirm).
6. **Delivery dedup** is defined above (fan-out = queue/notify,
   cursor ack, dedup by seq); implementation must prove no double
   delivery across reconnect.
7. **Replica/succession fencing:** epoch/fencing needed so two hosts
   never both sequence (split-brain) during takeover.
8. **Human endpoint/cursor:** a human has no pane/`session_id` —
   define the human client endpoint binding and cursor identity.
- Also open: admin succession/co-admin/transfer mechanics, channel
  discovery details, log retention, history-on-join policy,
  per-channel cursors in the prototype.

## Slices

Issue-first, one small PR each, real-run evidence:

1. CLI + agent interface on the prototype store (this slice).
2. hc: pane↔pane substrate the admin mod needs (endpoint addressing,
   DM transport, outbound queue) — channel semantics stay in QuickJS.
   Not started until the merge-queue/conflict check for herdr-core.
3. QuickJS channel mod: admin-hosted log/sequencing/fan-out over the
   hc substrate + `herdr.claim/say/dm/…` API.
4. Channel mod view + attention surface (parked behind function).
5. Later: cross-machine over Tailscale herd + one-time-pass invite;
   phone inherits via the thin client. UNVERIFIED until real tailnet.
