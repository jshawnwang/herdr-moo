// herdr-moo mod — channel function inside herdr-rtui QuickJS.
//
// Function first, minimal UI: join, inbox/unread badge, say, claim/
// release, members/claims view. The mod is a client of the moo
// channel: it execs the moo CLI (trusted-mod exec, argv only) against
// the channel store. Channel semantics stay in moo; hc is transport.
//
// Config via environment inherited by rtui (set before launching):
//   MOO_CLI   path to bin/moo.mjs   (required unless `moo` on PATH)
//   MOO_ID    your identity         (default: human)
//   MOO_SPACE task channel          (default: default)
//   MOO_HOME  store dir             (default: ./.moo)
//   MOO_ROLE  human|agent|bot       (default: human)
// Same package shape for herdr-app (rename mod.js to main.js);
// herdr-app GUI is UNVERIFIED until actually run there.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Button, Input, InputState } from "gpui-base";
import { theme, exec, setBadge } from "herdr";

// Args pass through "$@" — user text is never interpolated into the
// shell string. Identity/space/store come from the environment.
function moo(args) {
  return exec("sh", [
    "-c",
    'if [ -n "$MOO_CLI" ]; then exec node "$MOO_CLI" "$@"; else exec moo "$@"; fi',
    "moo",
    "--json",
    ...args,
  ]).then((r) => {
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "moo failed").trim());
    return JSON.parse(r.stdout);
  });
}

export default class MooMod extends View {
  init(props, cx) {
    this.status = "joining…";
    this.unread = 0;
    this.messages = [];
    this.members = [];
    this.claims = [];
    this.sayInput = InputState.new({ placeholder: "say… /ack /release (Enter)" });
    this.claimInput = InputState.new({ placeholder: "claim file… (Enter)" });
    this.sayInput.on("submit", (_e, cx) => {
      const text = this.sayInput.value().trim();
      if (!text) return;
      this.sayInput.set_value("");
      // Keyboard path for the buttons: /ack /release /refresh
      if (text === "/ack") return this.run(cx, () => moo(["inbox", "--ack"]), "acked");
      if (text === "/release") return this.run(cx, () => moo(["release"]), "released");
      if (text === "/refresh") return this.refresh(cx, false);
      this.run(cx, () => moo(["say", text]), "said");
    });
    this.claimInput.on("submit", (_e, cx) => {
      const file = this.claimInput.value().trim();
      if (!file) return;
      this.claimInput.set_value("");
      this.run(cx, async () => {
        const r = await moo(["claim", file]);
        if (r.overlaps && r.overlaps.length) {
          throw new Error("OVERLAP " + file + " held by " +
            r.overlaps[0].holders.join(", ") + " — talk before you edit");
        }
        return r;
      }, "claimed " + file);
    });
    this.sayInput.focus();
    this.refresh(cx, true);
    // Poll inbox for the unread badge; pull model, nothing pushed
    // into any pane.
    this.timer = setInterval(() => this.refresh(cx, false), 3000);
  }

  run(cx, fn, ok) {
    fn()
      .then(() => { this.status = ok; return this.refresh(cx, false); })
      .catch((e) => { this.status = String(e.message || e); cx.notify(); });
  }

  async refresh(cx, join) {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      if (join) await moo(["join"]);
      // Serial: host caps concurrent exec at 4.
      const box = await moo(["inbox"]);
      const members = await moo(["members"]);
      const claims = await moo(["claims"]);
      this.unread = box.unread;
      this.messages = box.messages.slice(-6);
      this.members = members;
      this.claims = claims;
      if (join) this.status = "joined";
      setBadge(this.unread > 0 ? "●" : "○");
    } catch (e) {
      this.status = "moo: " + String(e.message || e);
      setBadge("!");
    } finally {
      this.refreshing = false;
    }
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const line = (s, color) =>
      div().text_size(12).text_color(color || t.muted).child(s);
    const btn = (id, label, fn) =>
      Button.new(id).px(12).py(6).bg(t.raised)
        .on_click((_e, cx) => fn(cx)).child(label);
    const rows = [
      div().font_semibold().text_size(16).text_color(t.foreground)
        .child("moo · unread " + this.unread),
      line(this.status),
      line("members: " + (this.members.map((m) => m.id + "(" + m.role + ")").join(" ") || "-")),
      line("claims: " + (this.claims.map((c) => c.file + "<-" + c.by).join(" ") || "-")),
    ];
    for (const m of this.messages) {
      rows.push(line("#" + m.seq + " " + m.from + ": " + m.text, t.foreground));
    }
    rows.push(Input.new(this.sayInput));
    rows.push(Input.new(this.claimInput));
    rows.push(h_flex().gap(8)
      .child(btn("moo-ack", "Ack inbox", (cx) =>
        this.run(cx, () => moo(["inbox", "--ack"]), "acked")))
      .child(btn("moo-release", "Release claims", (cx) =>
        this.run(cx, () => moo(["release"]), "released")))
      .child(btn("moo-refresh", "Refresh", (cx) => this.refresh(cx, false))));
    let view = v_flex().p(16).gap(8).bg(t.background);
    for (const r of rows) view = view.child(r);
    return view;
  }
}
