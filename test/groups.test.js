// テンプレートのグループ化のテスト（依存なし: node --test）
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { Storage, UI } = require(path.join(__dirname, "..", "youtube_chat-helper", "inject.js"));

const GLOBAL = "__global__";
const CH = "Lofi Tone Art";

// Node の localStorage は環境によって未定義なので、メモリ上のものを差し込む
beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
});
afterEach(() => {
  delete globalThis.localStorage;
});

const t = (text, extra = {}) => ({ timestamp: "2026-12-17T00:00:00Z", content: [text], caption: text, ...extra });
const seed = (global, channel) => Storage.saveData({ global, channels: [{ name: CH, href: "", data: channel }] });

test("setGroup: テンプレートにグループ名を付け、空文字で外す。並び順は変えない", () => {
  seed([t("a"), t("b"), t("c")], []);
  Storage.setGroup(GLOBAL, 1, " あいさつ ");
  assert.deepEqual(Storage.getData().global.map(x => x.group), [undefined, "あいさつ", undefined]);
  Storage.setGroup(GLOBAL, 1, "");
  assert.equal("group" in Storage.getData().global[1], false);
});

test("setGroup: チャンネル別テンプレートにも付けられる", () => {
  seed([], [t("x"), t("y")]);
  Storage.setGroup(CH, 0, "応援");
  assert.equal(Storage.getData().channels[0].data[0].group, "応援");
});

test("getGroupNames: その範囲（グローバル／チャンネル）のグループ名を出現順で返す", () => {
  seed([t("a", { group: "B" }), t("b", { group: "A" }), t("c", { group: "B" })], [t("x", { group: "C" })]);
  assert.deepEqual(Storage.getGroupNames(GLOBAL), ["B", "A"]);
  assert.deepEqual(Storage.getGroupNames(CH), ["C"]);
});

test("renameGroup: 同じ範囲の同名グループだけ名前を変える", () => {
  seed([t("a", { group: "旧" }), t("b", { group: "旧" })], [t("x", { group: "旧" })]);
  Storage.renameGroup(GLOBAL, "旧", "新");
  assert.deepEqual(Storage.getData().global.map(x => x.group), ["新", "新"]);
  assert.equal(Storage.getData().channels[0].data[0].group, "旧");
});

test("ungroup: グループを解除し、中のテンプレートは残す", () => {
  seed([t("a", { group: "G" }), t("b"), t("c", { group: "G" })], []);
  Storage.ungroup(GLOBAL, "G");
  const g = Storage.getData().global;
  assert.equal(g.length, 3);
  assert.equal(g.some(x => "group" in x), false);
});

test("moveTemplate でグローバル⇔チャンネルを移ってもグループ名は保たれる", () => {
  seed([t("a", { group: "G" })], [t("x")]);
  Storage.moveTemplate(GLOBAL, 0, false, { name: CH, href: "" });
  assert.equal(Storage.getData().channels[0].data[1].group, "G");
});

test("buildButtonLayout: グループは最初のメンバーの位置に 1 つだけ置き、メンバーは元の index を保つ", () => {
  const entries = [t("a"), t("b", { group: "G" }), t("c"), t("d", { group: "G" }), t("e", { group: "H" })]
    .map((e, i) => ({ ...e, index: i }));
  const layout = UI.buildButtonLayout(entries);
  assert.deepEqual(
    layout.map(item => (item.type === "group" ? `[${item.name}:${item.members.map(m => m.index).join(",")}]` : item.entry.index)),
    [0, "[G:1,3]", 2, "[H:4]"]
  );
});

test("buildButtonLayout: 空白だけのグループ名はグループ扱いしない", () => {
  const layout = UI.buildButtonLayout([{ ...t("a", { group: "  " }), index: 0 }]);
  assert.equal(layout[0].type, "template");
});

test("groupPreview は 1 件目のテンプレートの最初のスタンプを返す", () => {
  const { UI } = require("../youtube_chat-helper/inject.js");
  const stamp = { alt: ":a:", src: "https://example.com/a.png" };
  assert.deepEqual(UI.groupPreview({ members: [{ content: ["前", stamp, { alt: ":b:", src: "b" }] }, { content: ["x"] }] }), { image: stamp });
});

test("groupPreview はスタンプが無ければ別名か文字列の先頭を返す", () => {
  const { UI } = require("../youtube_chat-helper/inject.js");
  assert.deepEqual(UI.groupPreview({ members: [{ content: ["こんにちは"], alias: "挨" }] }), { text: "挨" });
  assert.deepEqual(UI.groupPreview({ members: [{ content: ["おはようございます"] }] }), { text: "おはよう…" });
  assert.deepEqual(UI.groupPreview({ members: [{ content: ["草"] }] }), { text: "草" });
});

test("groupPreview は別名（文字とスタンプの配列）を見本に使う", () => {
  const { UI } = require("../youtube_chat-helper/inject.js");
  const aliasStamp = { alt: ":alias:", src: "https://example.com/alias.png" };
  const contentStamp = { alt: ":c:", src: "https://example.com/c.png" };
  assert.deepEqual(UI.groupPreview({ members: [{ content: [contentStamp], alias: [aliasStamp] }] }), { image: aliasStamp });
  assert.deepEqual(UI.groupPreview({ members: [{ content: [contentStamp], alias: ["あいさつ"] }] }), { text: "あいさつ" });
  // 古いデータの文字列の別名
  assert.deepEqual(UI.groupPreview({ members: [{ content: [contentStamp], alias: "おつかれさま" }] }), { text: "おつかれ…" });
});
