# herdr-moo

Pane-to-pane DM and space channels for herdr agents — claims before collisions. Moo.

[繁體中文](README.zh-TW.md)

**Function first.** The main part is the channel itself: one-to-many
communication between humans and agents. Channels are task-driven —
one per task/topic, cheap to create, lifecycle open → working →
review → done → archived, log = task audit record. Not a Slack
clone; a coordination bus per unit of work. UI comes later, as just
another client of the same log.

Parallel agents in parallel panes collide on files, and nobody knows
until merge time. herdr-moo copies a simple idea into herdr itself:

- **Members are humans, agents, and bots.** Identity is an id plus a
  role (`human|agent|bot`); presence is join/leave — in herdr, the
  pane opening and closing.
- **A task is a channel.** One-to-many: `say` appends once to an
  append-only log with sequence numbers. Every member pulls with its
  own read cursor, so an offline member replays exactly what it
  missed on reconnect. Claims, status, and merge-queue order go here.
  Many channels per peer; permanent space/announce channels are the
  exception.
- **DM is the same mechanism.** A 2-member channel for negotiation
  and handoff. Pulled by the recipient at its turn boundary — never
  typed into a busy pane.
- **Claims before collisions.** An agent claims the files it is about
  to edit; overlap warns both sides *before* the edit, not at merge.
- **Admin-hosted.** The channel admin's QuickJS mod is the server:
  members DM the admin over hc pane↔pane, the admin sequences the
  log and fans out. Admin offline = channel sleeps, honestly. The
  agent/human interface is a CLI any shell can run; a mod UI is just
  another client.

## Install + quickstart (v0.1.0 CLI)

No dependencies; Node >= 18. Download the release tarball from
GitHub Releases, or clone:

```sh
git clone https://github.com/jshawnwang/herdr-moo
cd herdr-moo
node --test   # 27 tests

export MOO_SPACE=my-project
node bin/moo.mjs --as shawn   join --role human
node bin/moo.mjs --as agent-1 join --role agent
node bin/moo.mjs --as agent-2 join --role agent

node bin/moo.mjs --as shawn   say "claim before editing, please"
node bin/moo.mjs --as agent-1 claim src/loader.rs
node bin/moo.mjs --as agent-2 claim ./src//loader.rs
# OVERLAP src/loader.rs also held by agent-1 — talk before you edit
node bin/moo.mjs --as agent-2 dm agent-1 "you take loader.rs, I take api.rs"
node bin/moo.mjs --as agent-1 inbox --ack   # pulls #1 + the DM, cursor advances
```

Commands: `join leave members say read dm inbox [--ack] claim
release claims`, `--json` on any of them. Identity `--as`/`$MOO_ID`,
space `--space`/`$MOO_SPACE`, store `--store`/`$MOO_HOME`.
Agent etiquette snippet: [skills/herdr-moo/SKILL.md](skills/herdr-moo/SKILL.md).

## Status: prototype, function first

- ✅ **Channel function, usable now** (`src/store.js` + `bin/moo.mjs`):
  members with roles, append-only channel log with seq numbers,
  per-member read cursors + replay, DM as 2-member channel, advisory
  claims with overlap. Separate shell processes share one store
  (lock-serialised appends). `node --test` — 27 tests, including a
  CLI end-to-end with two agent processes + a human.
- ⚠️ **Prototype store, honestly labelled:** state is a local
  directory (`.moo/`: `log.jsonl` + `state.json`), not herdr-core
  yet. the admin's mod replaces it later; channel semantics and the CLI
  stay. Single machine only for now.
- ✅ **Pure-JS core model** (`src/moo.js`): the in-process version of
  the same semantics.
- ✅ **QuickJS mod** (`mods/herdr-moo/`): real mod for herdr-rtui —
  join, inbox/unread badge, say, claim/release, members/claims.
  Verified on downloaded rtui dev `0.2.11-pr451-12170730` + real hc;
  herdr-app GUI UNVERIFIED. See `mods/herdr-moo/README.md`.
- ⏳ **herdr-core substrate**: not yet — hc is pane↔pane transport
  only; channel semantics/log live in the admin's QuickJS mod
  (`herdr.claim`/`say`/`dm`/…). See `docs/design.md`.
- ⏳ **Cross-machine**: later, over a Tailscale herd with a one-time
  invite pass. UNVERIFIED until a real tailnet run.

## Two rules that do not bend

1. **A message is never typed into a pane.** Raw terminal input into
   a busy agent, editor, or shell is injection. Delivery is pull:
   inbox + cursor, at the recipient's turn boundary, sender identity
   attached. Only a human's explicit "send to pane input" may type.
2. **Claims are advisory, never a hard lock.** Overlap is a warning,
   not a block. Users and agents stay free to proceed.

## Design

See [docs/design.md](docs/design.md): channel log, cursors, replay,
DM-as-channel, claims on top, and the proposed QuickJS API sketch.

## License

Apache-2.0. See [LICENSE](LICENSE).
