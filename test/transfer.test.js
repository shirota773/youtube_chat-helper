const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../youtube_chat-helper/transfer.js");

const tpl = (content, extra = {}) => ({ timestamp: "2026-12-01T00:00:00.000Z", content, caption: "", ...extra });

test("buildExport は形式名・版・データ・設定を持つ", () => {
  const chatData = { global: [tpl(["草"])], channels: [] };
  const out = T.buildExport({ chatData, settings: { autoLoadStamps: false }, now: new Date("2026-12-17T01:02:03Z") });
  assert.equal(out.app, "youtube-chat-helper");
  assert.equal(out.formatVersion, 1);
  assert.equal(out.exportedAt, "2026-12-17T01:02:03.000Z");
  assert.deepEqual(out.chatData, chatData);
  assert.deepEqual(out.settings, { autoLoadStamps: false });
});

test("parseStored は null や壊れた文字列を空データにする", () => {
  assert.deepEqual(T.parseStored(null), { channels: [], global: [] });
  assert.deepEqual(T.parseStored("{broken"), { channels: [], global: [] });
  assert.deepEqual(T.parseStored(JSON.stringify({ global: [tpl(["a"])] })), { channels: [], global: [tpl(["a"])] });
});

test("parseImport は書き出したファイルを読める", () => {
  const exported = T.buildExport({ chatData: { global: [tpl(["草"])], channels: [{ name: "A", href: "", data: [tpl(["x"])] }] }, settings: { hideEmojiSearch: true }, now: new Date() });
  const parsed = T.parseImport(JSON.stringify(exported));
  assert.equal(parsed.chatData.global.length, 1);
  assert.equal(parsed.chatData.channels[0].name, "A");
  assert.deepEqual(parsed.settings, { hideEmojiSearch: true });
});

test("parseImport は localStorage の chatData をそのまま貼ったものも読める（設定なし）", () => {
  const parsed = T.parseImport(JSON.stringify({ channels: [], global: [tpl(["草"])] }));
  assert.equal(parsed.chatData.global.length, 1);
  assert.equal(parsed.settings, null);
});

test("parseImport は JSON でないものと形の違うものを日本語のエラーで弾く", () => {
  assert.throws(() => T.parseImport("not json"), /JSON として読めません/);
  assert.throws(() => T.parseImport(JSON.stringify({ foo: 1 })), /このファイルの形式/);
  assert.throws(() => T.parseImport(JSON.stringify({ app: "youtube-chat-helper", formatVersion: 99, chatData: { global: [], channels: [] } })), /新しい版/);
  assert.throws(() => T.parseImport(JSON.stringify({ global: [{ caption: "content が無い" }], channels: [] })), /テンプレート/);
  assert.throws(() => T.parseImport(JSON.stringify({ global: [], channels: [{ data: [] }] })), /チャンネル名/);
});

test("parseImport は設定のうち文字列・数値・真偽値だけを残す", () => {
  const text = JSON.stringify({ app: "youtube-chat-helper", formatVersion: 1, chatData: { global: [], channels: [] }, settings: { a: true, b: "1px", c: 3, d: { x: 1 }, e: null } });
  assert.deepEqual(T.parseImport(text).settings, { a: true, b: "1px", c: 3 });
});

test("mergeChatData は同じ内容を飛ばし、無いものだけ足す", () => {
  const current = { global: [tpl(["草"]), tpl(["a", { alt: ":x:", emojiId: "E1" }])], channels: [{ name: "A", href: "h", data: [tpl(["1"])] }] };
  const incoming = {
    global: [tpl(["草"], { group: "別グループ" }), tpl(["a", { alt: ":x:", emojiId: "E1", src: "other" }]), tpl(["新"], { group: "g" })],
    channels: [{ name: "A", href: "", data: [tpl(["1"]), tpl(["2"])] }, { name: "B", href: "hb", data: [tpl(["b"]), tpl(["b"])] }]
  };
  const { data, added, skipped } = T.mergeChatData(current, incoming);
  assert.deepEqual(data.global.map(t => t.content[0]), ["草", "a", "新"]);
  assert.equal(data.global[2].group, "g");
  assert.equal(data.global[0].group, undefined, "既存のテンプレートは書き換えない");
  assert.deepEqual(data.channels.map(c => [c.name, c.href, c.data.map(t => t.content[0])]), [["A", "h", ["1", "2"]], ["B", "hb", ["b"]]]);
  assert.equal(added, 3);
  assert.equal(skipped, 4);
  assert.equal(current.global.length, 2, "引数は書き換えない");
});

test("summarize はテンプレート数とチャンネル数を数える", () => {
  const s = T.summarize({ global: [tpl(["a"]), tpl(["b"])], channels: [{ name: "A", data: [tpl(["c"])] }, { name: "B", data: [] }] });
  assert.deepEqual(s, { global: 2, channels: 2, channelTemplates: 1, total: 3 });
});
