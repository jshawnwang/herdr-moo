// The two-human demo scenario (evidence/moo-two-human.png) as a repeatable
// test: two humans, one task channel, claim collision -> negotiate in
// channel -> split files -> status review -> export. Every step is a
// separate CLI process, like separate panes. Drop into test/ to run in CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = process.env.MOO_CLI ??
  fileURLToPath(new URL("../bin/moo.mjs", import.meta.url));
const moo = (store, as, ...args) => JSON.parse(execFileSync(
  "node",
  [CLI, "--store", store, "--as", as, "--space", "task-loader", "--json", ...args],
  { encoding: "utf8" },
));

test("two humans: overlap -> negotiate -> split -> review -> export", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "moo-two-human-"));

  // Alice opens the task channel and is its admin host; Bob joins.
  const ch = moo(dir, "alice", "create", "--label", "loader fix");
  assert.equal(ch.admin, "alice");
  assert.equal(ch.status, "open");
  moo(dir, "alice", "join", "--role", "human");
  moo(dir, "bob", "join", "--role", "human");
  assert.equal(moo(dir, "alice", "status", "working").status, "working");

  // Both claim the same file: Bob gets the OVERLAP warning, advisory only.
  assert.deepEqual(moo(dir, "alice", "claim", "src/loader.rs").overlaps, []);
  const clash = moo(dir, "bob", "claim", "./src//loader.rs");
  assert.deepEqual(clash.overlaps,
    [{ file: "src/loader.rs", by: "bob", holders: ["alice"] }]);

  // They negotiate in the channel; Alice pulls it from her inbox and acks.
  moo(dir, "bob", "say", "overlap — you take loader.rs, I take loader_test.rs");
  const aliceBox = moo(dir, "alice", "inbox");
  assert.equal(aliceBox.unread, 1);
  assert.equal(aliceBox.messages[0].from, "bob");
  moo(dir, "alice", "inbox", "--ack");
  assert.equal(moo(dir, "alice", "inbox").unread, 0);

  // Bob backs off loader.rs and claims the test file instead: clean split.
  assert.equal(moo(dir, "bob", "release", "src/loader.rs").released, 1);
  assert.deepEqual(moo(dir, "bob", "claim", "src/loader_test.rs").overlaps, []);
  const claims = moo(dir, "alice", "claims");
  assert.deepEqual(
    Object.fromEntries(claims.map((c) => [c.file, c.by])),
    { "src/loader.rs": "alice", "src/loader_test.rs": "bob" },
  );

  // Alice confirms; Bob sees it. Admin moves the task to review.
  moo(dir, "alice", "say", "split agreed");
  assert.deepEqual(
    moo(dir, "bob", "inbox").messages.map((m) => m.text),
    ["split agreed"],
  );
  assert.equal(moo(dir, "alice", "status", "review").status, "review");

  // Export is the trace summary that can go back to GitHub/Gitea.
  const { summary } = moo(dir, "alice", "export");
  assert.match(summary, /loader fix \(alice\/#task-loader\) — review/);
  assert.match(summary, /members: alice, bob/);
});
