// Utils.getChannelInfo の iframe 経路のテスト（依存なし: node --test）
// 埋め込みチャット iframe の URL は live_chat?continuation=... で v= を持たず、
// ヘッダーにチャンネル名も無い（2026-12 実測）。その状態でもチャンネル名を返すこと。
const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { Utils } = require(path.join(__dirname, "..", "youtube_chat-helper", "inject.js"));

const CHANNEL_SELECTOR = "ytd-channel-name#channel-name yt-formatted-string#text a";
const EMBED_URL = "https://www.youtube.com/live_chat?continuation=0ofMyAOEARpeQ2lr";

// selector の一部一致で要素を返す最小の document
const fakeDocument = (elements = {}) => ({
  querySelector(selector) {
    const key = Object.keys(elements).find(k => selector.includes(k));
    return key ? elements[key] : null;
  }
});
const link = (name, href) => ({ innerText: ` ${name} `, href });

// 2026-12 実測のチャットデータ（必要な部分だけ）
const chatData = (categories) => ({
  actionPanel: {
    liveChatMessageInputRenderer: {
      pickers: [{ emojiPickerRenderer: { categories } }]
    }
  }
});
const customCategory = {
  emojiPickerCategoryRenderer: {
    categoryId: "pdg-emotes-UCIB228QNsdJDSX8bocYCZOA",
    title: { simpleText: "Lofi Tone Art" },
    categoryType: "CATEGORY_TYPE_CUSTOM"
  }
};
const globalCategory = {
  emojiPickerCategoryRenderer: {
    categoryId: "UCkszU2WH9gy1mb0dV-11UJg",
    title: { simpleText: "YouTube" },
    categoryType: "CATEGORY_TYPE_GLOBAL"
  }
};

const setFrame = ({ href = EMBED_URL, parent, doc }) => {
  const url = new URL(href);
  const top = {};
  globalThis.window = {
    location: { href, search: url.search },
    get parent() {
      if (parent === "cross-origin") throw new Error("SecurityError: Blocked a frame");
      return parent;
    },
    top
  };
  globalThis.window.self = globalThis.window;
  globalThis.document = doc;
};

afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
});

test("YouTube 視聴ページに埋め込まれた iframe: 親ページのチャンネル名を使う（視聴ページ側と同じキー）", () => {
  const parentDoc = fakeDocument({ [CHANNEL_SELECTOR]: link("Lofi Tone Art", "https://www.youtube.com/@Lo-fi_chill_mix") });
  setFrame({ parent: { document: parentDoc }, doc: fakeDocument() });
  assert.deepEqual(Utils.getChannelInfo(), { name: "Lofi Tone Art", href: "https://www.youtube.com/@Lo-fi_chill_mix" });
});

test("親がクロスオリジン（Holodex 等）: ピッカーのチャンネル用カテゴリ名を使う", () => {
  const doc = fakeDocument({ "yt-live-chat-renderer": { data: chatData([customCategory, globalCategory]) } });
  setFrame({ parent: "cross-origin", doc });
  assert.deepEqual(Utils.getChannelInfo(), {
    name: "Lofi Tone Art",
    href: "https://www.youtube.com/channel/UCIB228QNsdJDSX8bocYCZOA"
  });
});

test("チャンネル独自スタンプが無く URL に v= がある: 従来どおり Video_ID", () => {
  const doc = fakeDocument({ "yt-live-chat-renderer": { data: chatData([globalCategory]) } });
  setFrame({ href: "https://www.youtube.com/live_chat?v=abc123&embed_domain=holodex.net", parent: "cross-origin", doc });
  assert.deepEqual(Utils.getChannelInfo(), { name: "Video_abc123", href: "https://www.youtube.com/watch?v=abc123" });
});

test("手がかりが何も無ければ null", () => {
  setFrame({ parent: "cross-origin", doc: fakeDocument() });
  assert.equal(Utils.getChannelInfo(), null);
});

test("channelFromChatData: actionPanel が無い（未ログイン）なら null", () => {
  assert.equal(Utils.channelFromChatData({ emojis: [] }), null);
  assert.equal(Utils.channelFromChatData(null), null);
});
