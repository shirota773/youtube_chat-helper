// EmojiResolver の単体テスト（依存パッケージなし: node --test）
// カタログの形は 2026-12 にライブチャットで実測した emojiManager / data.emojis のエントリに合わせている。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { EmojiResolver } = require(path.join(__dirname, "..", "youtube_chat-helper", "inject.js"));

const custom = (emojiId, label, shortcut, extra = {}) => ({
  emojiId,
  shortcuts: shortcut ? [shortcut] : [],
  searchTerms: [label],
  image: { accessibility: { accessibilityData: { label } }, thumbnails: [] },
  isCustomEmoji: true,
  ...extra
});
const unicode = (char, shortcuts) => ({ emojiId: char, shortcuts, searchTerms: [], isCustomEmoji: false });

const CATALOG = [
  custom("UC_x/hand", "hand-pink-waving", ":hand-pink-waving:"),
  custom("UC_x/flower-rainbow-heart-red", "pride-flower-rainbow-heart", ":pride-flower-rainbow-heart:"),
  custom("UC_ch/ytg", "ytg", ":ytg:"),
  custom("UC_ch/pdg-w", "levels_w", ":levels_w:", { isLocked: true }),
  custom("UC_ch/noshortcut", "no-shortcut", null),
  unicode("😀", [":grinning_face:", ":grinning:"])
];
const index = () => EmojiResolver.buildIndex(CATALOG);

test("保存済み emojiId があればそれで引き、ショートカットに置き換える", () => {
  const r = EmojiResolver.buildInsertion([{ alt: "別名になったラベル", src: "x", emojiId: "UC_x/hand" }], index());
  assert.equal(r.text, ":hand-pink-waving:");
  assert.deepEqual(r.skipped, []);
});

test("emojiId の無い既存データは alt と表示名の一致で引く", () => {
  const r = EmojiResolver.buildInsertion([{ alt: "pride-flower-rainbow-heart", src: "x" }], index());
  assert.equal(r.text, ":pride-flower-rainbow-heart:");
});

test("alt がショートカット名でも引ける（コロン有無・大文字小文字を問わない）", () => {
  assert.equal(EmojiResolver.buildInsertion([{ alt: ":ytg:" }], index()).text, ":ytg:");
  assert.equal(EmojiResolver.buildInsertion([{ alt: "YTG" }], index()).text, ":ytg:");
});

test("Unicode 絵文字は文字そのものを入れる", () => {
  assert.equal(EmojiResolver.buildInsertion([{ alt: "😀", src: "x" }], index()).text, "😀");
});

test("カタログに無い Unicode 絵文字もテキストとして入れる", () => {
  const r = EmojiResolver.buildInsertion([{ alt: "👏" }], index());
  assert.equal(r.text, "👏");
  assert.deepEqual(r.skipped, []);
});

test("メンバー限定（isLocked）は入れずに locked として報告する", () => {
  const r = EmojiResolver.buildInsertion(["a", { alt: "levels_w" }, "b"], index());
  assert.equal(r.text, "ab");
  assert.deepEqual(r.skipped, [{ name: "levels_w", reason: "locked" }]);
});

test("このチャンネルに無いスタンプは入れずに missing として報告する", () => {
  const r = EmojiResolver.buildInsertion([{ alt: "other-channel-stamp", src: "x" }], index());
  assert.equal(r.text, "");
  assert.deepEqual(r.skipped, [{ name: "other-channel-stamp", reason: "missing" }]);
});

test("ショートカットを持たないカスタムスタンプは missing 扱い", () => {
  const r = EmojiResolver.buildInsertion([{ alt: "no-shortcut" }], index());
  assert.deepEqual(r.skipped, [{ name: "no-shortcut", reason: "missing" }]);
});

test("テキストとスタンプを順番どおり 1 本の文字列に組み立てる", () => {
  const r = EmojiResolver.buildInsertion(
    ["こんにちは", { alt: "pride-flower-rainbow-heart" }, " テスト ", { alt: "ytg" }, { alt: "😀" }],
    index()
  );
  assert.equal(r.text, "こんにちは:pride-flower-rainbow-heart: テスト :ytg:😀");
});

test("readCatalog: 入力欄の emojiManager.emojis を優先して読む", () => {
  const input = { emojiManager: { emojis: CATALOG } };
  const doc = { querySelector: (sel) => (sel === "yt-live-chat-text-input-field-renderer#input" ? input : null) };
  assert.equal(EmojiResolver.readCatalog(doc), CATALOG);
});

test("readCatalog: emojiManager が無ければ yt-live-chat-renderer の data.emojis を読む", () => {
  const renderer = { data: { emojis: CATALOG } };
  const doc = { querySelector: (sel) => (sel === "yt-live-chat-renderer" ? renderer : null) };
  assert.equal(EmojiResolver.readCatalog(doc), CATALOG);
});

test("readCatalog: どちらも無ければ null（呼び出し側は旧方式へ）", () => {
  const doc = { querySelector: () => null };
  assert.equal(EmojiResolver.readCatalog(doc), null);
});
