#!/usr/bin/env node
// moo — herdr-moo channel CLI. Any shell agent or human can run it.
// This is the main product surface: the channel function itself.
// A mod UI, when it comes, is just another client of the same log.
//
// Identity: --as <id> or $MOO_ID. Space: --space <name> or $MOO_SPACE
// (default "default"). Store: --store <dir> or $MOO_HOME (default ./.moo,
// prototype local store — herdr-core replaces it later).
// Output: human text by default, --json for agents/scripts.
import path from "node:path";
import { openStore } from "../src/store.js";

const argv = process.argv.slice(2);
const opts = { json: false, ack: false };
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--json") opts.json = true;
  else if (a === "--ack") opts.ack = true;
  else if (a === "--from-join") opts["from-join"] = true;
  else if (a.startsWith("--")) opts[a.slice(2)] = argv[++i];
  else positional.push(a);
}
const [cmd, ...rest] = positional;
const id = opts.as || process.env.MOO_ID;
const space = opts.space || process.env.MOO_SPACE || "default";
const storeDir = opts.store || process.env.MOO_HOME || path.join(process.cwd(), ".moo");

const HELP = `moo — pane/agent/human channel (prototype local store)

  moo join [--as ID] [--space S] [--role human|agent|bot] [--label L]
           [--owner HUMAN] [--session ACCT] [--session-id ID] [--endpoint PANE]
           [--cwd DIR] [--worktree W] [--repo R] [--branch B]  (context, not identity)
           [--agent-kind muse|opencode|...] [--agent-version V] [--model M]
           [--capabilities inbox,claims,dm,host]
  moo create [--label L]       create channel; you are the admin host
  moo channel                  show channel admin + label
  moo status <open|working|review|done|archived>  (admin only)
  moo add <member> [--from-join]  grow channel; added member sees ALL history by default
  moo rename <label...>        rename channel label (admin/co-admin)
  moo export                   publish-ready summary; admin posts to forge for a public link (explicit, scrub first)
  moo leave | moo members
  moo say <text...>            one-to-many to the space channel
  moo read [--since SEQ]       channel log (replay)
  moo dm <member> <text...>    1x1, same log, pulled by recipient
  moo inbox [--ack]            unread for me; --ack advances cursor
  moo claim <file...>          advisory; overlap warns, never locks
  moo release [file...] | moo claims

Identity --as/$MOO_ID, space --space/$MOO_SPACE, store --store/$MOO_HOME.
--json on any command for machine output.`;

function out(obj, human) {
  console.log(opts.json ? JSON.stringify(obj, null, 2) : human);
}
function fmt(m) {
  return `#${m.seq} [${m.kind === "dm" ? "dm" : m.channel}] ${m.from} (${m.role}): ${m.text}`;
}
function needId() {
  if (!id) throw new Error("who are you? pass --as <id> or set MOO_ID");
  return id;
}

try {
  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(HELP);
    process.exit(cmd ? 0 : 1);
  }
  const store = openStore(storeDir);
  switch (cmd) {
    case "join": {
      const m = store.join(needId(), { space, role: opts.role || process.env.MOO_ROLE || "agent", label: opts.label || id, owner: opts.owner || null, session: opts.session || null,
    sessionId: opts["session-id"] || process.env.MOO_SESSION_ID || null,
    endpoint: opts.endpoint || null,
    context: (opts.cwd || opts.worktree || opts.repo || opts.branch)
      ? { cwd: opts.cwd || null, worktree: opts.worktree || null, repo: opts.repo || null, branch: opts.branch || null }
      : null,
    agent: opts["agent-kind"] ? {
      kind: opts["agent-kind"],
      version: opts["agent-version"] || null,
      model: opts.model || null,
      capabilities: (opts.capabilities || "inbox,claims,dm").split(",").filter(Boolean),
    } : null });
      out(m, `joined #${m.space} as ${m.id} (${m.role})`);
      break;
    }
    case "create": {
      const ch = store.createChannel(needId(), { space, label: opts.label || null,
      forge: opts.forge ? { forge: opts.forge, repo: opts.repo || null, issue: opts.issue || null, pr: opts.pr || null, branch: opts.branch || null } : null });
      out(ch, `channel #${ch.space} "${ch.label}" admin=${ch.admin}${ch.existed ? " (already existed)" : ""}`);
      break;
    }
    case "channel": {
      const ch = store.channel(space);
      out(ch, ch ? `#${ch.space} "${ch.label}" admin=${ch.admin} status=${ch.status}` : "(no such channel yet)");
      break;
    }
    case "status": {
      const ch = store.setStatus(needId(), space, rest[0]);
      out(ch, `#${ch.space} "${ch.label}" status=${ch.status} admin=${ch.admin}`);
      break;
    }
    case "add": {
      const r = store.addMember(needId(), space, rest[0], { shareHistory: !opts["from-join"] });
      out(r, `added ${r.member} to #${space} (history: ${r.shareHistory ? "all" : "from-join"})`);
      break;
    }
    case "rename": {
      const ch = store.renameChannel(needId(), space, rest.join(" "));
      out(ch, `#${ch.space} label="${ch.label}" admin=${ch.admin}`);
      break;
    }
    case "export": {
      const text = store.exportSummary(space);
      out({ space, summary: text }, text);
      break;
    }
    case "leave":
      out({ left: store.leave(needId()) }, `left`);
      break;
    case "members": {
      const ms = store.members(space);
      out(ms, ms.map((m) => `${m.id} (${m.role}) #${m.space}`).join("\n") || "(no members)");
      break;
    }
    case "say": {
      const m = store.say(needId(), rest.join(" "), space, { evidence: opts.evidence || null });
      out(m, fmt(m));
      break;
    }
    case "read": {
      const ms = store.read(space, { since: Number(opts.since || 0) });
      out(ms, ms.map(fmt).join("\n") || "(empty)");
      break;
    }
    case "dm": {
      const [to, ...words] = rest;
      if (!to) throw new Error("usage: moo dm <member> <text...>");
      const r = store.dm(needId(), to, words.join(" "));
      out(r, r.delivered ? fmt(r.message) : `not delivered: ${r.reason}`);
      if (!r.delivered) process.exitCode = 2;
      break;
    }
    case "inbox": {
      const box = store.inbox(needId());
      let acked = null;
      if (opts.ack && box.messages.length) {
        acked = store.ack(id, box.messages[box.messages.length - 1].seq);
      }
      out({ ...box, acked },
        box.messages.map(fmt).join("\n") || "(inbox zero)");
      break;
    }
    case "claim": {
      const r = store.claim(needId(), rest, { note: opts.note || "" });
      out(r, [
        ...r.claimed.map((c) => `claimed ${c.file}`),
        ...r.overlaps.map((o) => `OVERLAP ${o.file} also held by ${o.holders.join(", ")} — talk before you edit (advisory, not locked)`),
      ].join("\n"));
      break;
    }
    case "release": {
      const r = store.release(needId(), rest.length ? rest : null);
      out(r, `released ${r.released} claim(s)`);
      break;
    }
    case "claims": {
      const cs = store.claims(space);
      out(cs, cs.map((c) => `${c.file} <- ${c.by} (${c.role})${c.note ? " — " + c.note : ""}`).join("\n") || "(no claims)");
      break;
    }
    default:
      console.error(`unknown command: ${cmd}\n\n${HELP}`);
      process.exit(1);
  }
} catch (e) {
  if (opts.json) console.log(JSON.stringify({ error: String(e.message || e) }));
  else console.error(`moo: ${e.message || e}`);
  process.exit(1);
}
