# herdr-moo

herdr agent 之間的 pane 對 pane DM 與 space channel — 先 claim，再避免衝突。Moo。

[English](README.md)

**Function first。** 主要部分是 channel 本身：人類與 agent 的
one-to-many 溝通。Channel 是 task-driven — 一個 task/topic 一個
channel，便宜建立，lifecycle open → working → review → done →
archived，log 就是 task audit record。不是 Slack clone；是每個
工作單位的 coordination bus。UI 之後再說，它只是同一個 log 的
另一個 client。

平行 pane 裡的平行 agent 會撞到同一個檔案，而且要到 merge 時才發現。
herdr-moo 把一個簡單的想法搬進 herdr 本身：

- **成員是人類、agent 與 bot。** Identity 是 id 加 role
  （`human|agent|bot`）；presence 是 join/leave — 在 herdr 裡就是
  pane 開與關。
- **Task 就是 channel。** One-to-many：`say` append 一次到
  append-only log，帶 sequence number。每個成員用自己的 read
  cursor 拉取，離線成員重連時剛好 replay 錯過的訊息。
  Claim、狀態、merge queue 順序都發這裡。
- **DM 是同一個機制。** 2-member channel，用於協商與交接。
  收件者在 turn boundary 自己拉 — 永遠不打進忙碌的 pane。
- **先 claim，再避免衝突。** Agent 編輯前先 claim 檔案；overlap
  在編輯*之前*警告雙方，而不是 merge 時。
- **Admin-hosted。** Channel admin 的 QuickJS mod 就是 server：
  成員透過 hc pane↔pane DM admin，admin 給 log 排序並 fan-out。
  Admin 離線 = channel 睡著，誠實標示。Agent/人類介面是任何
  shell 都能跑的 CLI；mod UI 只是另一個 client。

## 安裝 + quickstart（v0.1.0 CLI）

無相依套件；Node >= 18。從 GitHub Releases 下載 release tarball，
或 clone：

```sh
git clone https://github.com/jshawnwang/herdr-moo
cd herdr-moo
node --test   # 26 個測試

export MOO_SPACE=my-project
node bin/moo.mjs --as shawn   join --role human
node bin/moo.mjs --as agent-1 join --role agent
node bin/moo.mjs --as agent-2 join --role agent

node bin/moo.mjs --as shawn   say "claim before editing, please"
node bin/moo.mjs --as agent-1 claim src/loader.rs
node bin/moo.mjs --as agent-2 claim ./src//loader.rs
# OVERLAP src/loader.rs also held by agent-1 — talk before you edit
node bin/moo.mjs --as agent-2 dm agent-1 "you take loader.rs, I take api.rs"
node bin/moo.mjs --as agent-1 inbox --ack   # 拉到 #1 + DM，cursor 前進
```

指令：`join leave members say read dm inbox [--ack] claim
release claims`，每個都能加 `--json`。Identity 用 `--as`/`$MOO_ID`，
space 用 `--space`/`$MOO_SPACE`，store 用 `--store`/`$MOO_HOME`。
Agent 禮儀 snippet：[skills/herdr-moo/SKILL.md](skills/herdr-moo/SKILL.md)。

## 狀態：prototype，function first

- ✅ **Channel function，現在可用**（`src/store.js` + `bin/moo.mjs`）：
  帶 role 的成員、帶 seq 的 append-only channel log、per-member
  read cursor + replay、DM 即 2-member channel、advisory claims
  與 overlap。不同 shell process 共用一個 store（lock 序列化
  append）。`node --test` — 26 個測試，含兩個 agent process +
  一個人類的 CLI end-to-end。
- ⚠️ **Prototype store，誠實標示：** 狀態是本機目錄（`.moo/`：
  `log.jsonl` + `state.json`），還不是 herdr-core。之後 admin 的 mod 取代
  store；channel 語意與 CLI 不變。目前僅單機。
- ✅ **純 JS core model**（`src/moo.js`）：同語意的 in-process 版本。
- ✅ **QuickJS mod**（`mods/herdr-moo/`）：herdr-rtui 真 mod —
  join、inbox/unread badge、say、claim/release、members/claims。
  已在下載的 rtui dev `0.2.11-pr451-12170730` + 真 hc 驗證；
  herdr-app GUI UNVERIFIED。見 `mods/herdr-moo/README.md`。
- ⏳ **herdr-core substrate**：尚未 — hc 只是 pane↔pane transport；
  channel 語意/log 在 admin 的 QuickJS mod
  （`herdr.claim`/`say`/`dm`/…）。見 `docs/design.md`。
- ⏳ **跨機器**：之後，透過 Tailscale herd 加 one-time invite pass。
  真 tailnet 跑過之前都是 UNVERIFIED。

## 兩條不退讓的規則

1. **訊息永遠不打進 pane。** 把 raw terminal input 打進忙碌的
   agent、editor 或 shell 是 injection。Delivery 是 pull：
   inbox + cursor，在收件者 turn boundary，附 sender identity。
   只有人類明確的「send to pane input」可以打字進去。
2. **Claim 是 advisory，永遠不是 hard lock。** Overlap 是警告，
   不是阻擋。使用者與 agent 保持自由。

## 設計

見 [docs/design.md](docs/design.md)：channel log、cursor、replay、
DM-as-channel、claims 在其上，以及提議的 QuickJS API sketch。

## 授權

Apache-2.0。見 [LICENSE](LICENSE)。
