import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openStore } from "../src/store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "moo-test-"));
const CLI = fileURLToPath(new URL("../bin/moo.mjs", import.meta.url));
const moo = (store, as, ...args) =>
  execFileSync("node", [CLI, "--store", store, "--as", as, "--json", ...args],
    { encoding: "utf8" });

test("one-to-many: human + agents, say appends once, all members pull it", () => {
  const s = openStore(tmp());
  s.join("shawn", { space: "proj", role: "human" });
  s.join("agent-1", { space: "proj", role: "agent" });
  s.join("agent-2", { space: "proj", role: "agent" });
  const m = s.say("shawn", "queue: agent-1 first, then agent-2");
  assert.equal(m.seq, 1);
  assert.equal(s.inbox("agent-1").unread, 1);
  assert.equal(s.inbox("agent-2").messages[0].from, "shawn");
  assert.equal(s.inbox("shawn").unread, 0); // not unread for the sender
});

test("offline member replays exactly what it missed, ack advances cursor", () => {
  const dir = tmp();
  const s = openStore(dir);
  s.join("agent-1", { space: "proj" });
  s.join("agent-2", { space: "proj" });
  s.say("agent-1", "starting loader.rs");
  s.say("agent-1", "done, your turn");
  s.dm("agent-1", "agent-2", "rebase after me");
  // agent-2 was "offline"; a fresh store handle = reconnect.
  const s2 = openStore(dir);
  const box = s2.inbox("agent-2");
  assert.deepEqual(box.messages.map((m) => m.seq), [1, 2, 3]);
  s2.ack("agent-2", 3);
  assert.equal(s2.inbox("agent-2").unread, 0);
  s.say("agent-1", "one more");
  assert.deepEqual(s2.inbox("agent-2").messages.map((m) => m.text), ["one more"]);
});

test("DM is a 2-member channel: only the recipient's inbox sees it", () => {
  const s = openStore(tmp());
  s.join("a", { space: "proj" });
  s.join("b", { space: "proj" });
  s.join("c", { space: "proj" });
  assert.equal(s.dm("a", "b", "you take api/").delivered, true);
  assert.equal(s.inbox("b").unread, 1);
  assert.equal(s.inbox("c").unread, 0);
  assert.deepEqual(s.dm("a", "ghost", "hi"), { delivered: false, reason: "unknown-member" });
  // Channel read does not leak DMs.
  assert.equal(s.read("proj").length, 0);
});

test("claims: overlap warns across members, advisory, leave drops", () => {
  const s = openStore(tmp());
  s.join("a", { space: "proj" });
  s.join("b", { space: "proj" });
  assert.deepEqual(s.claim("a", ["src/loader.rs"]).overlaps, []);
  const r = s.claim("b", ["./src//loader.rs"]);
  assert.deepEqual(r.overlaps, [{ file: "src/loader.rs", by: "b", holders: ["a"] }]);
  assert.equal(s.claims("proj").length, 2); // both stand
  s.leave("a");
  assert.deepEqual(s.claims("proj").map((c) => c.by), ["b"]);
});

test("roles are validated; identity is required", () => {
  const s = openStore(tmp());
  assert.throws(() => s.join("x", { role: "overlord" }), TypeError);
  assert.throws(() => s.say("ghost", "hi"), /unknown member/);
});

test("CLI e2e: two shell processes + human, one-to-many, replay, claim overlap", () => {
  const dir = tmp();
  moo(dir, "shawn", "join", "--space", "proj", "--role", "human");
  moo(dir, "agent-1", "join", "--space", "proj", "--role", "agent");
  moo(dir, "agent-2", "join", "--space", "proj", "--role", "agent");
  // Each moo() call is a separate process, like separate panes.
  const said = JSON.parse(moo(dir, "shawn", "--space", "proj", "say", "both of you: claim before editing"));
  assert.equal(said.seq, 1);
  const claim1 = JSON.parse(moo(dir, "agent-1", "--space", "proj", "claim", "src/loader.rs"));
  assert.deepEqual(claim1.overlaps, []);
  const claim2 = JSON.parse(moo(dir, "agent-2", "--space", "proj", "claim", "./src//loader.rs"));
  assert.equal(claim2.overlaps[0].holders[0], "agent-1");
  JSON.parse(moo(dir, "agent-2", "--space", "proj", "dm", "agent-1", "you take loader.rs, I take api.rs"));
  const box = JSON.parse(moo(dir, "agent-1", "--space", "proj", "inbox"));
  assert.deepEqual(box.messages.map((m) => m.kind), ["channel", "dm"]);
  const acked = JSON.parse(moo(dir, "agent-1", "--space", "proj", "inbox", "--ack"));
  assert.equal(acked.acked.cursor, 2);
  const after = JSON.parse(moo(dir, "agent-1", "--space", "proj", "inbox"));
  assert.equal(after.unread, 0);
  const members = JSON.parse(moo(dir, "shawn", "--space", "proj", "members"));
  assert.deepEqual(members.map((m) => m.role).sort(), ["agent", "agent", "human"]);
});

test("identity is not a pane: owner/session/endpoint are separate fields", () => {
  const s = openStore(tmp());
  s.join("shawn", { space: "proj", role: "human" });
  const a = s.join("agent-1", {
    space: "proj", role: "agent",
    owner: "shawn", session: "acct-1", endpoint: "pane-7",
  });
  assert.equal(a.owner, "shawn");
  assert.equal(a.endpoint, "pane-7");
  // Reconnect from a different pane: same identity, new endpoint.
  const a2 = s.join("agent-1", {
    space: "proj", role: "agent",
    owner: "shawn", session: "acct-1", endpoint: "pane-9",
  });
  assert.equal(a2.endpoint, "pane-9");
  assert.equal(a2.joinedAt, a.joinedAt);
});

test("admin-hosted channel: creator is admin, label sticks, first joiner hosts otherwise", () => {
  const s = openStore(tmp());
  const ch = s.createChannel("shawn", { space: "proj", label: "Project Moo" });
  assert.equal(ch.admin, "shawn");
  assert.equal(ch.label, "Project Moo");
  s.join("agent-1", { space: "proj" });
  assert.equal(s.channel("proj").admin, "shawn"); // join does not steal admin
  const s2 = openStore(tmp());
  s2.join("agent-9", { space: "auto" });
  assert.equal(s2.channel("auto").admin, "agent-9");
});

test("many channels per peer: multi-membership, aggregated inbox", () => {
  const s = openStore(tmp());
  s.join("shawn", { space: "alpha", role: "human" });
  s.join("shawn", { space: "beta", role: "human" });
  s.join("agent-1", { space: "alpha" });
  s.join("agent-2", { space: "beta" });
  s.say("agent-1", "alpha news", "alpha");
  s.say("agent-2", "beta news", "beta");
  const box = s.inbox("shawn");
  assert.deepEqual(box.messages.map((m) => m.channel), ["alpha", "beta"]);
  assert.throws(() => s.say("agent-1", "wrong room", "beta"), /not a member/);
});

test("task lifecycle: admin moves status, archived channel rejects say", () => {
  const s = openStore(tmp());
  s.createChannel("shawn", { space: "task-1", label: "fix loader" });
  s.join("shawn", { space: "task-1", role: "human" });
  s.join("agent-1", { space: "task-1" });
  assert.equal(s.channel("task-1").status, "open");
  assert.throws(() => s.setStatus("agent-1", "task-1", "working"), /only admin/);
  s.setStatus("shawn", "task-1", "working");
  s.setStatus("shawn", "task-1", "archived");
  assert.throws(() => s.say("agent-1", "late", "task-1"), /archived/);
  assert.throws(() => s.setStatus("shawn", "task-1", "bogus"), TypeError);
});

test("session_id is identity, cwd is context: stable id, mutable context", () => {
  const s = openStore(tmp());
  const a = s.join("agent-1", { space: "proj", owner: "shawn", session: "acct",
    context: { cwd: "/work/a", branch: "main" } });
  assert.ok(a.sessionId); // generated when harness gives none
  const b = s.join("agent-1", { space: "proj", owner: "shawn", session: "acct",
    context: { cwd: "/work/b", branch: "feat" } });
  assert.equal(b.sessionId, a.sessionId); // identity stable
  assert.equal(b.context.cwd, "/work/b"); // context moved
  const c = s.join("agent-2", { space: "proj", sessionId: "sess-123" });
  assert.equal(c.sessionId, "sess-123"); // harness-provided wins
});

test("agent kind/version/capabilities are context, protocol stamped", () => {
  const s = openStore(tmp());
  const a = s.join("agent-1", { space: "proj",
    agent: { kind: "muse", version: "1.3", model: null, capabilities: ["inbox", "claims", "dm", "host"] } });
  assert.equal(a.agent.kind, "muse");
  assert.equal(a.mooProtocol, 1);
});

test("forge metadata + evidence + explicit export summary", () => {
  const s = openStore(tmp());
  s.createChannel("shawn", { space: "task-9", label: "fix loader",
    forge: { forge: "gitea", repo: "team/proj", issue: 9, branch: "fix-9" } });
  s.join("agent-1", { space: "task-9" });
  s.say("agent-1", "done", "task-9", { evidence: "commit abc123, 24/24 tests" });
  const out = s.exportSummary("task-9");
  assert.match(out, /gitea team\/proj issue=9/);
  assert.match(out, /commit abc123/);
  assert.match(out, /UNVERIFIED/);
  assert.doesNotMatch(out, /done\n/); // summary, not raw log dump
});

test("DM grows into group: same channel, co-admin, rename, history floor", () => {
  const s = openStore(tmp());
  s.join("a", { space: "proj" }); s.join("b", { space: "proj" }); s.join("c", { space: "proj" });
  s.dm("a", "b", "private first");
  const chId = "dm:a|b";
  assert.equal(s.channel(chId).admin, "a");
  assert.equal(s.channel(chId).coAdmin, "b");
  s.addMember("b", chId, "c"); // co-admin can grow it
  s.renameChannel("a", chId, "task: loader fix");
  assert.equal(s.channel(chId).label, "task: loader fix");
  // c does not see prior DM history (from-join default proposal)
  assert.equal(s.inbox("c").messages.filter((m) => m.channel === chId).length, 0);
  s.say("a", "now a group", chId);
  assert.equal(s.inbox("c").messages.filter((m) => m.channel === chId).length, 1);
  assert.throws(() => s.addMember("c", chId, "a"), /only admin/);
});
