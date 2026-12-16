# herdr-moo

Pane-to-pane DM and space channels for herdr agents — claims before collisions. Moo.

[繁體中文](README.zh-TW.md)

Parallel agents in parallel panes collide on files, and nobody knows
until merge time. herdr-moo copies a simple idea into herdr itself:

- **Presence is the pane.** Open a pane, you join. Close it, you leave.
- **A space is a channel.** Every pane in the space is a member.
  Claims, status, and merge-queue order go to the channel.
- **DM is 1×1.** Pane-to-pane negotiation and handoff go to a DM.
- **Claims before collisions.** An agent claims the files it is about
  to edit; if another pane already holds one, both sides get an
  overlap warning *before* the edit, not at merge.
- **No extra daemon.** The client is just a QuickJS mod. State
  (claims, messages, members) belongs in herdr-core, so every client
  sees the same channel and it survives a client restart.

## Status: prototype

Honest status, in order of what exists:

- ✅ **Pure-JS core prototype** (`src/moo.js`): members, advisory
  claims with overlap detection, channel log, per-pane message
  queue, DM with sender identity and mute. No dependencies.
  `node --test` — 11 tests. `node examples/demo.mjs` — runnable demo.
- 🚧 **Mod skeleton** (`mods/herdr-moo/`): shape follows existing
  herdr mods (`mod.json` + `mod.js`). It renders a placeholder only.
  UNVERIFIED in herdr-rtui and herdr-app — not run in either yet.
- ⏳ **herdr-core integration**: not yet. The claim table, overlap
  event, and per-pane queue need to live in hc; the QuickJS host API
  (`herdr.claim` / `say` / `dm` / `onMessage` / `onOverlap`) does not
  exist yet. See `docs/design.md` for the sketch.
- ⏳ **Cross-machine**: later, over a Tailscale herd with a one-time
  invite pass. Not built; UNVERIFIED until a real tailnet run.

## Two rules that do not bend

1. **A DM is never typed into a pane.** Raw terminal input into a
   busy agent, editor, or shell is injection. Messages go to a
   per-pane queue and are rendered by the mod, with sender identity
   attached. Only a human's explicit "send to pane input" action may
   type into a pane.
2. **Claims are advisory, never a hard lock.** Overlap is a warning,
   not a block. Users and agents stay free to proceed.

## Try the prototype

```sh
node --test            # 11 tests, no dependencies
node examples/demo.mjs # two agents, one file, one overlap warning
```

```js
import { createMoo } from "./src/moo.js";

const moo = createMoo();
moo.join("pane-1", { space: "my-project", label: "agent-1" });
moo.join("pane-2", { space: "my-project", label: "agent-2" });

moo.claim("pane-1", ["src/loader.rs"]);
moo.claim("pane-2", ["./src//loader.rs"]).overlaps;
// [{ file: "src/loader.rs", paneId: "pane-2", holders: ["pane-1"] }]

moo.dm("pane-2", "pane-1", "you take loader.rs, I take api.rs");
moo.drain("pane-1"); // the DM, with sender identity
```

## Design

See [docs/design.md](docs/design.md): claim table, overlap event,
per-pane queue, and the proposed QuickJS API sketch
(`herdr.claim` / `herdr.say` / `herdr.dm` / `herdr.onMessage` /
`herdr.onOverlap`, with `herdr.moo` as a possible friendly alias —
sketch only, nothing is wired up yet).

## License

Apache-2.0. See [LICENSE](LICENSE).
