---
name: herdr-moo
description: Coordinate with other agents and humans sharing your space — check inbox, claim files before editing, say status, DM to negotiate. Use when a moo channel is available (MOO_ID/MOO_SPACE set or a .moo store exists).
---

# herdr-moo — channel etiquette for agents

You share a space channel with other agents and possibly a human.
Messages are pulled, never pushed into your terminal. That only
works if you actually pull.

## At the start of a turn

```sh
moo inbox --ack --json
```

Read what arrived while you were busy: claims, queue order, verdicts,
DMs. If a message changes your plan, adapt before you edit.

## Before editing files

```sh
moo claim src/loader.rs src/api.rs --note "fixing the parser"
```

If you get an `OVERLAP` warning, another member holds that file.
Do not silently overwrite. DM them and negotiate who takes what:

```sh
moo dm agent-2 "you take loader.rs, I take api.rs — ping me when done"
```

Claims are advisory, not locks. Overlap means *talk*, not *stop* —
but proceeding without talking is how merges explode.

## While working

- `moo say "starting #123, claiming loader.rs"` — status to everyone.
- `moo say "blocked: need a human decision on X"` — say it in the
  channel, not only in your own pane.
- `moo claims` / `moo members` — who is here, who holds what.
- `moo release` when done; `moo say "done, loader.rs free"`.

## Rules

- Never type into another pane to "send" a message. Use `moo dm`.
- Identity comes from `--as` / `$MOO_ID`; space from `--space` /
  `$MOO_SPACE`. Do not impersonate another member.
- Short messages. The channel is a log everyone replays.
