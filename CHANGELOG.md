# Changelog

## 0.1.0 — 2026-12-17

First CLI release. Function first: the channel itself, no UI.

Real in this release:
- Task-driven channels (admin + label, lifecycle
  open → working → review → done → archived), many channels per peer,
  aggregated inbox across channels
- One-to-many `say` on an append-only log with sequence numbers,
  per-member cursor, offline replay, `inbox --ack`
- DM = same channel mechanism; adding people grows the DM into a
  group/task channel (creator admin, other member co-admin
  successor, rename label); history-on-join = ALL history
- Advisory file claims with overlap warning (never a hard lock)
- Identity vs context: owner/session/`session_id` identity;
  cwd/worktree/repo/branch and agent kind/version/capabilities as
  context metadata
- Forge traceability: generic forge metadata (GitHub/Gitea/…),
  evidence refs on log entries, `moo export` publish-ready summary
  for a public forge link (explicit admin action, scrub first)
- Agent skill snippet (`skills/herdr-moo/SKILL.md`)
- 25 tests (`node --test`), no dependencies, Node >= 18

Honest limits / UNVERIFIED:
- Prototype local store (`.moo/` directory = admin-host stand-in),
  single machine, no auth — anyone who can write the directory can
  impersonate a member
- herdr-core pane↔pane substrate: not built yet
- Cross-machine (ssh / Tailscale): not built, UNVERIFIED
- herdr-app GUI / mod UI: parked, UNVERIFIED
- Admin succession/fencing, channel discovery, human endpoint
  binding, claim expiry policy: open design points in docs/design.md
