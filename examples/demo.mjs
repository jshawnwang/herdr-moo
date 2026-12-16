// Runnable prototype demo: two agents, one file, no silent collision.
//   node examples/demo.mjs
import { createMoo } from "../src/moo.js";

const moo = createMoo();
moo.join("pane-1", { space: "my-project", label: "agent-1" });
moo.join("pane-2", { space: "my-project", label: "agent-2" });

moo.onOverlap((e) =>
  console.log(`overlap: ${e.paneId} also claimed ${e.file} (held by ${e.holders.join(", ")})`),
);

console.log("agent-1 claims src/loader.rs");
moo.claim("pane-1", ["src/loader.rs"], { note: "fixing the parser" });
moo.say("pane-1", "claiming src/loader.rs");

console.log("agent-2 claims the same file, spelled differently");
moo.claim("pane-2", ["./src//loader.rs"]);

console.log("agent-2 negotiates by DM instead of overwriting");
moo.dm("pane-2", "pane-1", "you take loader.rs, I take api.rs — ping me when done");

console.log("\nagent-1 inbox:");
for (const m of moo.drain("pane-1")) console.log(`  [${m.kind}] ${m.fromLabel}: ${m.text}`);
console.log("agent-2 inbox:");
for (const m of moo.drain("pane-2")) console.log(`  [${m.kind}] ${m.fromLabel}: ${m.text}`);
console.log("\nclaims now (advisory — both stand until released):");
for (const c of moo.claims()) console.log(`  ${c.file}  <- ${c.paneId}`);
