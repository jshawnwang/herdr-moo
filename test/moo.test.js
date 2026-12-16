import { test } from "node:test";
import assert from "node:assert/strict";
import { createMoo, normalizePath } from "../src/moo.js";

function twoPanes() {
  const moo = createMoo();
  moo.join("pane-a", { space: "proj", label: "agent-a" });
  moo.join("pane-b", { space: "proj", label: "agent-b" });
  moo.join("pane-c", { space: "other", label: "agent-c" });
  return moo;
}

test("normalizePath collapses ./, // and .. segments", () => {
  assert.equal(normalizePath("./src//mods/../mods/loader.rs"), "src/mods/loader.rs");
  assert.throws(() => normalizePath("../escape.rs"), RangeError);
  assert.throws(() => normalizePath(""), TypeError);
});

test("presence: join lists members of a space, leave removes them", () => {
  const moo = twoPanes();
  assert.deepEqual(moo.membersOf("proj").map((m) => m.paneId), ["pane-a", "pane-b"]);
  assert.equal(moo.leave("pane-a"), true);
  assert.equal(moo.leave("pane-a"), false);
  assert.deepEqual(moo.membersOf("proj").map((m) => m.paneId), ["pane-b"]);
});

test("claim with no holder reports no overlap", () => {
  const moo = twoPanes();
  const { claimed, overlaps } = moo.claim("pane-a", ["src/loader.rs"]);
  assert.equal(claimed.length, 1);
  assert.deepEqual(overlaps, []);
});

test("overlapping claim warns both ways and stays advisory (both hold)", () => {
  const moo = twoPanes();
  const events = [];
  moo.onOverlap((e) => events.push(e));
  moo.claim("pane-a", ["src/loader.rs"]);
  // Same file, spelled differently, must still collide.
  const { overlaps } = moo.claim("pane-b", ["./src//loader.rs"]);
  assert.deepEqual(overlaps, [{ file: "src/loader.rs", paneId: "pane-b", holders: ["pane-a"] }]);
  assert.deepEqual(events, overlaps);
  // Advisory, not a lock: both claims stand.
  assert.equal(moo.claims().filter((c) => c.file === "src/loader.rs").length, 2);
});

test("re-claiming your own file is not an overlap", () => {
  const moo = twoPanes();
  moo.claim("pane-a", ["src/loader.rs"]);
  assert.deepEqual(moo.claim("pane-a", ["src/loader.rs"]).overlaps, []);
});

test("release and leave drop claims", () => {
  const moo = twoPanes();
  moo.claim("pane-a", ["a.rs", "b.rs"]);
  assert.equal(moo.release("pane-a", ["a.rs"]), 1);
  assert.deepEqual(moo.claims().map((c) => c.file), ["b.rs"]);
  moo.leave("pane-a");
  assert.deepEqual(moo.claims(), []);
});

test("claims expire by ttl", () => {
  let t = 1000;
  const moo = createMoo({ now: () => t });
  moo.join("pane-a", { space: "proj" });
  moo.join("pane-b", { space: "proj" });
  moo.claim("pane-a", ["a.rs"], { ttlMs: 500 });
  t = 1600;
  assert.deepEqual(moo.claims(), []);
  assert.deepEqual(moo.claim("pane-b", ["a.rs"]).overlaps, []);
});

test("say queues for other space members only, and is logged", () => {
  const moo = twoPanes();
  moo.say("pane-a", "claiming loader.rs, queue: a then b");
  assert.deepEqual(moo.inbox("pane-a"), []);
  assert.equal(moo.inbox("pane-b").length, 1);
  assert.equal(moo.inbox("pane-b")[0].fromLabel, "agent-a");
  assert.deepEqual(moo.inbox("pane-c"), []); // different space
  assert.equal(moo.channelLog("proj").length, 1);
});

test("dm queues for the recipient only, with sender identity", () => {
  const moo = twoPanes();
  const seen = [];
  moo.onMessage((m) => seen.push(m));
  const res = moo.dm("pane-a", "pane-b", "you take api/, I take page/");
  assert.equal(res.delivered, true);
  const inbox = moo.drain("pane-b");
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].kind, "dm");
  assert.equal(inbox[0].from, "pane-a");
  assert.deepEqual(moo.inbox("pane-b"), []); // drain cleared it
  assert.equal(seen.length, 1);
});

test("dm to unknown or muted pane is not delivered, not queued", () => {
  const moo = twoPanes();
  assert.deepEqual(moo.dm("pane-a", "nope", "hi"), { delivered: false, reason: "unknown-pane" });
  moo.setAcceptDm("pane-b", false);
  assert.deepEqual(moo.dm("pane-a", "pane-b", "hi"), { delivered: false, reason: "dm-muted" });
  assert.deepEqual(moo.inbox("pane-b"), []);
});

test("validation: unknown pane and empty text fail loudly", () => {
  const moo = twoPanes();
  assert.throws(() => moo.claim("ghost", ["a.rs"]), /unknown pane/);
  assert.throws(() => moo.say("pane-a", "  "), TypeError);
  assert.throws(() => moo.claim("pane-a", []), TypeError);
});
