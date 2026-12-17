// Many task channels + all-history-on-join (docs/design.md) need a
// per-channel read cursor. With one global cursor per member, acking a
// DM (seq 2) hides an earlier message (seq 1) in a channel joined
// afterwards, even though history-on-join is ALL history.
// Every step is a separate CLI process, like separate panes.
// Drop into test/ to run in CI; currently FAILS against the prototype.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = process.env.MOO_CLI ??
  fileURLToPath(new URL("../bin/moo.mjs", import.meta.url));
const moo = (store, as, space, ...args) => JSON.parse(execFileSync(
  "node",
  [CLI, "--store", store, "--as", as, "--space", space, "--json", ...args],
  { encoding: "utf8" },
));

test("joining a channel later: all history reaches inbox despite earlier ack", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "moo-cursor-"));

  // Bob's task channel already has history before Alice joins it.
  moo(dir, "bob", "task-b", "create", "--label", "task-b");
  moo(dir, "bob", "task-b", "join", "--role", "human");
  moo(dir, "bob", "task-b", "say", "important history in B"); // seq 1

  // Alice is elsewhere; she receives and acks a DM with a later seq.
  moo(dir, "alice", "task-a", "join", "--role", "human");
  moo(dir, "bob", "task-a", "dm", "alice", "hi alice"); // seq 2
  const dmBox = moo(dir, "alice", "task-a", "inbox", "--ack");
  assert.deepEqual(dmBox.messages.map((m) => m.text), ["hi alice"]);

  // Alice joins task-b: all-history means seq 1 is unread for her,
  // regardless of the DM ack in another channel.
  moo(dir, "alice", "task-b", "join", "--role", "human");
  const box = moo(dir, "alice", "task-b", "inbox");
  assert.deepEqual(box.messages.map((m) => m.text),
    ["important history in B"]);

  // Acking that must not resurrect the DM, and inbox goes to zero.
  moo(dir, "alice", "task-b", "inbox", "--ack");
  assert.equal(moo(dir, "alice", "task-b", "inbox").unread, 0);
});
