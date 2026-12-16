# herdr-moo

herdr agent 之間的 pane 對 pane DM 與 space channel — 先 claim，再避免衝突。Moo。

[English](README.md)

平行 pane 裡的平行 agent 會撞到同一個檔案，而且要到 merge 時才發現。
herdr-moo 把一個簡單的想法搬進 herdr 本身：

- **Presence 就是 pane。** 開 pane 就加入，關 pane 就離開。
- **Space 就是 channel。** Space 裡每個 pane 都是成員。
  Claim、狀態、merge queue 順序都發到 channel。
- **DM 是 1×1。** Pane 之間的協商與交接走 DM。
- **先 claim，再避免衝突。** Agent 編輯前先 claim 檔案；如果另一個
  pane 已經持有，雙方在編輯*之前*就收到 overlap 警告，而不是 merge 時。
- **不需要額外 daemon。** Client 只是一個 QuickJS mod。狀態
  （claims、messages、members）放在 herdr-core，每個 client 看到
  同一個 channel，client 重啟也不會消失。

## 狀態：prototype

誠實狀態，依實際存在的順序：

- ✅ **純 JS core prototype**（`src/moo.js`）：members、advisory
  claims 與 overlap 偵測、channel log、per-pane message queue、
  帶 sender identity 與 mute 的 DM。無相依套件。
  `node --test` — 11 個測試。`node examples/demo.mjs` — 可跑的 demo。
- 🚧 **Mod skeleton**（`mods/herdr-moo/`）：形狀比照既有 herdr mod
  （`mod.json` + `mod.js`），目前只 render placeholder。
  在 herdr-rtui 與 herdr-app 都 UNVERIFIED — 尚未在任一邊跑過。
- ⏳ **herdr-core 整合**：尚未。Claim table、overlap event、
  per-pane queue 需要進 hc；QuickJS host API（`herdr.claim` /
  `say` / `dm` / `onMessage` / `onOverlap`）還不存在。
  Sketch 見 `docs/design.md`。
- ⏳ **跨機器**：之後，透過 Tailscale herd 加 one-time invite pass。
  尚未建；真 tailnet 跑過之前都是 UNVERIFIED。

## 兩條不退讓的規則

1. **DM 永遠不打進 pane。** 把 raw terminal input 打進忙碌的
   agent、editor 或 shell 是 injection。訊息進 per-pane queue，
   由 mod render，並附上 sender identity。只有人類明確的
   「send to pane input」動作可以打進 pane。
2. **Claim 是 advisory，永遠不是 hard lock。** Overlap 是警告，
   不是阻擋。使用者與 agent 保持自由。

## 試跑 prototype

```sh
node --test            # 11 個測試，無相依套件
node examples/demo.mjs # 兩個 agent、一個檔案、一個 overlap 警告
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
moo.drain("pane-1"); // DM，附 sender identity
```

## 設計

見 [docs/design.md](docs/design.md)：claim table、overlap event、
per-pane queue，以及提議的 QuickJS API sketch（`herdr.claim` /
`herdr.say` / `herdr.dm` / `herdr.onMessage` / `herdr.onOverlap`，
`herdr.moo` 作為可能的友善 alias — 僅 sketch，尚未接線）。

## 授權

Apache-2.0。見 [LICENSE](LICENSE)。
