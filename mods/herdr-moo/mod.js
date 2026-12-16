// herdr-moo mod skeleton — placeholder only.
//
// Shape follows existing herdr mods (View subclass, init/render(cx)).
// It does NOT talk to herdr-core yet: the claim/message host API
// (herdr.claim / say / dm / onMessage / onOverlap) does not exist.
// UNVERIFIED: not run in herdr-rtui or herdr-app. The working logic
// today is the pure-JS prototype in ../../src/moo.js (node --test).
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";

export default class MooMod extends View {
  init(props, cx) {
    this.claims = [];
    this.messages = [];
  }

  render(cx) {
    const t = theme();
    return v_flex().p(16).gap(12).bg(t.background)
      .child(div().font_semibold().text_size(16)
        .text_color(t.foreground).child("moo"))
      .child(div().text_size(12).text_color(t.muted)
        .child("prototype: hc integration not yet — no claims, no messages"))
      .child(div().text_size(12).text_color(t.muted)
        .child(this.claims.length + " claim(s), " + this.messages.length + " message(s)"));
  }
}
