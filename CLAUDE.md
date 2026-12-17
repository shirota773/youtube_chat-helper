# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# youtube_chat-helper

YouTube ライブチャット（YouTube 本体と Holodex 埋め込み）の入力欄下に、テンプレート（テキスト＋スタンプ列）ボタンを並べる Chrome 拡張（MV3）。ビルド工程・依存パッケージの無い素の JS。GitHub で公開中のリポジトリなので、ここに書く内容も公開前提で書く。

## Commands

```bash
# 構文チェック
node --check youtube_chat-helper/inject.js && node --check youtube_chat-helper/content.js && node --check youtube_chat-helper/popup.js
# 単体テスト（node 組み込みのランナー。依存なし）
node --test test/
```

- テストは `inject.js` 末尾の `typeof window === "undefined"` ガードで公開したモジュールを `require` する。DOM 部分は実機で確かめる。
- 実行: `chrome://extensions` → デベロッパーモード → 「パッケージ化されていない拡張機能を読み込む」で **`youtube_chat-helper/` サブフォルダ**（manifest.json がある方）を選ぶ。
- 反映: `inject.js` は web_accessible_resources なのでページ再読み込みだけで反映される。`content.js` / `manifest.json` を変えたときだけ拡張機能をリロードする。
- 実機検証の手順は KB の `pattern-live-extension-feedback-loop`（拡張を入れられないブラウザでの流し込み方も同ノート）。

## Architecture

- **3 つの実行コンテキストがあり、互いの API を直接使えない。**
  - `popup.js`: 設定 UI。`chrome.storage.local["chatHelperSettings"]` に書くだけ。
  - `content.js`（isolated world, `all_frames`, `document_start`）: 設定を `<script type="application/json" id="chat-helper-settings-data">` に書き出してから `inject.js` を `<script src>` で注入。設定変更は `chatHelperSettingsChanged` CustomEvent で流す。
  - `inject.js`（ページの main world）: 本体。`chrome.*` は使えない。設定は上記 JSON 要素 → `window.__CHAT_HELPER_SETTINGS__` → localStorage の順で読む。
- **テンプレートの保存先はページ側 `localStorage["chatData"]`**（`{ channels: [{name, href, data: [template]}], global: [template] }`、チャンネルは表示名で引く）。popup からは見えず、YouTube のサイトデータ削除で消える。
- **削除・移動・並べ替え・別名は配列の index で指定する。** グループは配列を分けず、各テンプレートの `group`（名前）で表す。ボタン列は `UI.buildButtonLayout` が同名グループを最初のメンバーの位置へ 1 つにまとめる。ドラッグ並べ替えは画面上の順ではなくドロップ先の `data-index` で決める（グループで隠れたボタンがあるため）。
- 設定「入力パネル位置」（`customInputPanelPosition`、既定オン）は `#panel-pages`（`#input-panel` の親）を `position: fixed` にし、入力欄ごとチャット右上へ移す。
- グループのポップオーバーは iframe の `body` 直下に `position: fixed` で出す。ボタン列（`z-index: 1`）の中に置くと入力欄（`#top`, `z-index: 200`）の下に潜る。下向きに開き、下に収まらないときだけ上向き。
- **初期化経路は 2 本。** iframe 内の自己初期化（`initializeCurrentFrame()`、擬似 iframe `{contentDocument: document}`）と、視聴ページ側から `iframe#chatframe` の `contentDocument` 越しの初期化。両方が同じ iframe を触りうるので `#chat-helper-buttons` は毎回作り直す。
- **スタンプ挿入はピッカーを使わない。** `UI.insertTemplate` はテンプレートを 1 本の文字列（カスタムスタンプは `shortcuts[0]`、Unicode は文字そのもの）にして入力欄要素の `insertText` を **1 回だけ**呼ぶ。YouTube 側が `:shortcut:` をスタンプに変換し、送信データも `emojiId` になる。照合元は入力欄要素の `emojiManager.emojis`（無ければ `yt-live-chat-renderer` の `data.emojis`）。読めないときだけ旧方式（ピッカーの `[alt]` クリック）。

## Conventions specific to this repo

- 設定キーを足すときは **4 か所** を揃える: `content.js` と `popup.js` の `defaultSettings`（popup は load/save も）、`popup.html` の入力要素、`inject.js` の `Settings.defaults`。
- ページへ値を渡すのにインライン `<script>` を使わない（YouTube の CSP で弾かれる。JSON データブロック方式はその回避策）。

## Gotchas

- **CCPPP（`:name:` 入力の変換）は `CCPPP.init` で `this.enabled = false` に固定されている。** popup のトグルは効かない。要望による無効化なので戻さない。
- スタンプ周り（詳細は KB の `pitfall-youtube-chat-inserttext-per-part-reverses-order-and-emojiregex-lastindex`）: `insertText` を部品ごとに呼ぶと非フォーカス時に逆順になる。`emojiManager.emojiRegex` に `.test()` しない。メンバー限定（`isLocked: true`）は文字列のまま残るので入れずに通知する。
- 埋め込みチャット iframe の URL は `live_chat?continuation=…` で `v=` もヘッダーのチャンネル名も無い。iframe 内の `Utils.getChannelInfo()` は、同一オリジンの親の `ytd-channel-name`（視聴ページ側の経路と同じキーになるので最優先）→ ピッカーの `CATEGORY_TYPE_CUSTOM` カテゴリ名 → `Video_<id>` の順で引く。
- バージョン表記が不一致: `manifest.json` は `3.0`、`ChatHelper.init` のログは `v2.7`。manifest を正とする。
- README の機能説明は古い（グローバルテンプレート・エイリアス・並べ替え等が未記載）。挙動の根拠はコード。
