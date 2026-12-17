# herdr-moo mod

Channel function inside herdr-rtui QuickJS: join, inbox/unread
badge, say, claim/release, members/claims view. Function first,
minimal UI. The mod execs the moo CLI (trusted-mod `exec`, argv
only) against the channel store; nothing is typed into any pane.

## Run in herdr-rtui

```sh
export MOO_CLI=$PWD/bin/moo.mjs   # from the herdr-moo checkout
export MOO_ID=shawn MOO_ROLE=human
export MOO_SPACE=my-task MOO_HOME=$PWD/.moo
herdr-rtui --mod mods/herdr-moo/mod.js
# or: herdr-rtui --install-mod mods/herdr-moo && herdr-rtui --mod herdr-moo
```

Type in the say field + Enter; claim field + Enter claims a file
(overlap warns, advisory). `/ack`, `/release`, `/refresh` in the
say field are the keyboard path for the buttons. Unread polls every
3 s and drives the status-bar badge (● unread, ○ clear, ! error).

Verified 2026-12-17 on downloaded herdr-rtui dev
`0.2.11-pr451-12170730` + real bundled hc (live shell pane): mod
joined, second identity claim+say appeared via poll (unread 1,
badge ●), say from the mod reached the other identity's inbox,
claiming the same file showed OVERLAP, `/ack` cleared unread/badge.
herdr-app: same package shape (rename `mod.js` to `main.js`), GUI
UNVERIFIED until actually run there.
