// YouTube Chat Helper - Refactored Version v2.1
// グローバル変数
const STORAGE_KEY = "chatData";
const SETTINGS_KEY = "chatHelperSettings";
const GLOBAL_CHANNEL_KEY = "__global__";

// ユーティリティ関数
const Utils = {
  safeQuerySelector(element, selector) {
    try {
      return element?.querySelector(selector) || null;
    } catch (e) {
      console.warn(`Selector Error: ${selector}`, e);
      return null;
    }
  },

  safeQuerySelectorAll(element, selector) {
    try {
      return element?.querySelectorAll(selector) || [];
    } catch (e) {
      console.warn(`Selector Error: ${selector}`, e);
      return [];
    }
  },

  getChannelInfo() {
    // iframe内のYouTubeチャットで実行されている場合
    const isInIframe = window.self !== window.top;
    const isYouTubeChatIframe = window.location.href.includes("youtube.com/live_chat");

    if (isInIframe && isYouTubeChatIframe) {
      // 埋め込み iframe の URL は live_chat?continuation=... で v= を持たず、ヘッダーにもチャンネル名が無い。
      // 方法1: 親が YouTube の視聴ページ（同一オリジン）なら、視聴ページ側の経路と同じ要素を読む。
      //        保存データのキー（チャンネル表示名）を視聴ページ側の経路とそろえるため最優先にする
      let parentDocument = null;
      try {
        parentDocument = window.parent.document;
      } catch (e) {
        // Holodex 等クロスオリジンの親は読めない
      }
      const parentChannel = this.safeQuerySelector(parentDocument, "ytd-channel-name#channel-name yt-formatted-string#text a");
      if (parentChannel) {
        return {
          name: parentChannel.innerText.trim(),
          href: parentChannel.href
        };
      }

      // 方法2: チャットデータのピッカーにある、チャンネル独自スタンプのカテゴリ名（= チャンネル名）
      const renderer = this.safeQuerySelector(document, "yt-live-chat-renderer");
      const fromChatData = renderer && this.channelFromChatData(renderer.data || renderer.__data);
      if (fromChatData) return fromChatData;

      // 方法3: チャットのヘッダー（旧レイアウト）
      const headerChannel = this.safeQuerySelector(
        document,
        "yt-live-chat-header-renderer #channel-name a, " +
        "yt-live-chat-header-renderer yt-formatted-string a"
      );
      if (headerChannel) {
        return {
          name: headerChannel.innerText.trim(),
          href: headerChannel.href
        };
      }

      // 方法4: URLから動画IDを取得してチャンネル識別
      const urlParams = new URLSearchParams(window.location.search);
      const videoId = urlParams.get('v');
      if (videoId) {
        return {
          name: `Video_${videoId}`,
          href: `https://www.youtube.com/watch?v=${videoId}`
        };
      }
    }

    // 通常のYouTubeページ
    let channelElement = this.safeQuerySelector(
      document,
      "ytd-channel-name#channel-name yt-formatted-string#text a"
    );

    if (channelElement) {
      return {
        name: channelElement.innerText.trim(),
        href: channelElement.href
      };
    }

    // Holodex親ページ用
    channelElement = this.safeQuerySelector(
      document,
      ".channel-name a, .video-channel a, [class*='channel'] a"
    );

    if (channelElement) {
      return {
        name: channelElement.innerText.trim(),
        href: channelElement.href
      };
    }

    // URLからチャンネル情報を取得（フォールバック）
    const url = window.location.href;
    if (url.includes("holodex.net")) {
      // Holodexの場合、ページタイトルやURLから推測
      const titleElement = this.safeQuerySelector(document, "h1, .video-title, title");
      if (titleElement) {
        return {
          name: "Holodex_" + (titleElement.innerText || "Unknown").trim().slice(0, 30),
          href: url
        };
      }
    }

    return null;
  },

  /**
   * ライブチャットのデータ（yt-live-chat-renderer の data）から、チャンネル独自スタンプの
   * ピッカーカテゴリ（CATEGORY_TYPE_CUSTOM）を探し、その名前をチャンネル名として返す。
   * 独自スタンプの無いチャンネルや未ログイン（actionPanel 無し）では null。
   * @param {object|null} chatData
   * @returns {{ name: string, href: string } | null}
   */
  channelFromChatData(chatData) {
    const pickers = chatData?.actionPanel?.liveChatMessageInputRenderer?.pickers;
    if (!Array.isArray(pickers)) return null;

    for (const picker of pickers) {
      const categories = picker?.emojiPickerRenderer?.categories;
      if (!Array.isArray(categories)) continue;
      for (const category of categories) {
        const c = category?.emojiPickerCategoryRenderer;
        if (!c || c.categoryType !== "CATEGORY_TYPE_CUSTOM") continue;
        const title = c.title?.simpleText || (c.title?.runs || []).map(r => r.text).join("");
        if (!title || !title.trim()) continue;
        const channelId = (String(c.categoryId || "").match(/UC[\w-]{22}/) || [])[0];
        return {
          name: title.trim(),
          href: channelId ? `https://www.youtube.com/channel/${channelId}` : ""
        };
      }
    }
    return null;
  },

  debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  },

  isHolodex() {
    return window.location.hostname.includes("holodex.net");
  },

  isYouTube() {
    return window.location.hostname.includes("youtube.com");
  }
};

// 設定管理
const Settings = {
  defaults: {
    ccpppEnabled: true,
    autoLoadStamps: true,
    hideEmojiCategoryTitles: false,
    hideEmojiSearch: false,
    hideChatTopBanner: false,
    customInputPanelPosition: true,
    chatPanelPagesWidth: "var(--my-chat-panel-pages-width)",
    chatPanelPagesHeight: "var(--my-chat-panel-pages-height)",
    chatPanelPagesMaxHeight: "initial",
    chatPanelPagesMaxWidth: "450px",
    chatPanelPagesMinWidth: "300px",
    chatPanelPagesRight: "0",
    chatPanelPagesLeft: ""
  },

  get() {
    // 最初の読み込み時にDOMから取得
    const settingsEl = document.getElementById("chat-helper-settings-data");
    if (settingsEl) {
      try {
        window.__CHAT_HELPER_SETTINGS__ = JSON.parse(settingsEl.textContent);
      } catch (e) {
        console.error("設定のパースエラー:", e);
      }
    }

    // content.jsから注入された設定を優先
    if (window.__CHAT_HELPER_SETTINGS__) {
      return { ...this.defaults, ...window.__CHAT_HELPER_SETTINGS__ };
    }

    // フォールバック: localStorageから読み込み
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      return { ...this.defaults, ...saved };
    } catch (e) {
      return this.defaults;
    }
  },

  save(settings) {
    // グローバル変数を更新
    window.__CHAT_HELPER_SETTINGS__ = settings;

    // localStorageにも保存（バックアップ）
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      return true;
    } catch (e) {
      console.error("設定保存エラー:", e);
      return false;
    }
  },

  set(key, value) {
    const settings = this.get();
    settings[key] = value;
    return this.save(settings);
  },

  // 設定変更イベントのリスナー
  listenForChanges(callback) {
    window.addEventListener("chatHelperSettingsChanged", (e) => {
      window.__CHAT_HELPER_SETTINGS__ = e.detail;
      callback(e.detail);
    });
  }
};

// ストレージ管理
const Storage = {
  getData() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { channels: [], global: [] };
    } catch (e) {
      console.error("ストレージデータの読み込みエラー:", e);
      return { channels: [], global: [] };
    }
  },

  saveData(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      console.error("ストレージデータの保存エラー:", e);
      return false;
    }
  },

  saveTemplate(newContent, isGlobal = false) {
    const data = this.getData();
    const template = {
      timestamp: new Date().toISOString(),
      content: newContent,
      caption: this.generateCaption(newContent)
    };

    if (isGlobal) {
      if (!data.global) data.global = [];
      data.global.push(template);
    } else {
      const channelInfo = Utils.getChannelInfo();
      if (!channelInfo) {
        console.warn("チャンネル情報が取得できません。");
        return false;
      }

      let channelIndex = data.channels.findIndex(ch => ch.name === channelInfo.name);
      if (channelIndex === -1) {
        data.channels.push({
          name: channelInfo.name,
          href: channelInfo.href,
          data: [template]
        });
      } else {
        data.channels[channelIndex].data.push(template);
      }
    }

    return this.saveData(data);
  },

  deleteTemplate(channelName, index) {
    const data = this.getData();

    if (channelName === GLOBAL_CHANNEL_KEY) {
      if (data.global && data.global[index]) {
        data.global.splice(index, 1);
      }
    } else {
      const channel = data.channels.find(ch => ch.name === channelName);
      if (!channel) return false;
      channel.data.splice(index, 1);
      if (channel.data.length === 0) {
        data.channels = data.channels.filter(ch => ch.name !== channelName);
      }
    }

    return this.saveData(data);
  },

  // テンプレートをグローバル⇔ローカルに移動
  moveTemplate(fromChannel, index, toGlobal, targetChannelInfo = null) {
    const data = this.getData();
    let template;

    // 元の場所から取得して削除
    if (fromChannel === GLOBAL_CHANNEL_KEY) {
      if (!data.global || !data.global[index]) return false;
      template = data.global.splice(index, 1)[0];
    } else {
      const channel = data.channels.find(ch => ch.name === fromChannel);
      if (!channel || !channel.data[index]) return false;
      template = channel.data.splice(index, 1)[0];
      if (channel.data.length === 0) {
        data.channels = data.channels.filter(ch => ch.name !== fromChannel);
      }
    }

    // 新しい場所に追加
    if (toGlobal) {
      if (!data.global) data.global = [];
      data.global.push(template);
    } else {
      const channelInfo = targetChannelInfo || Utils.getChannelInfo();
      if (!channelInfo) return false;

      let channelIndex = data.channels.findIndex(ch => ch.name === channelInfo.name);
      if (channelIndex === -1) {
        data.channels.push({
          name: channelInfo.name,
          href: channelInfo.href,
          data: [template]
        });
      } else {
        data.channels[channelIndex].data.push(template);
      }
    }

    return this.saveData(data);
  },

  // channelName（GLOBAL_CHANNEL_KEY かチャンネル名）のテンプレート配列。無ければ null
  templatesOf(data, channelName) {
    if (channelName === GLOBAL_CHANNEL_KEY) return data.global || null;
    const channel = data.channels.find(ch => ch.name === channelName);
    return channel ? channel.data : null;
  },

  // グループ名を付ける。空文字・空白なら外す。配列の並びは変えない（index 指定の他の操作を壊さないため）
  setGroup(channelName, index, groupName) {
    const data = this.getData();
    const template = (this.templatesOf(data, channelName) || [])[index];
    if (!template) return false;

    const name = typeof groupName === "string" ? groupName.trim() : "";
    if (name) {
      template.group = name;
    } else {
      delete template.group;
    }
    return this.saveData(data);
  },

  getGroupNames(channelName) {
    const templates = this.templatesOf(this.getData(), channelName) || [];
    const names = [];
    templates.forEach(t => {
      const name = typeof t.group === "string" ? t.group.trim() : "";
      if (name && !names.includes(name)) names.push(name);
    });
    return names;
  },

  renameGroup(channelName, oldName, newName) {
    const name = typeof newName === "string" ? newName.trim() : "";
    if (!name) return false;
    const data = this.getData();
    (this.templatesOf(data, channelName) || []).forEach(t => {
      if (t.group === oldName) t.group = name;
    });
    return this.saveData(data);
  },

  // グループを解除する。中のテンプレートはグループ無しで残る
  ungroup(channelName, groupName) {
    const data = this.getData();
    (this.templatesOf(data, channelName) || []).forEach(t => {
      if (t.group === groupName) delete t.group;
    });
    return this.saveData(data);
  },

  reorderTemplate(channelName, oldIndex, newIndex) {
    const data = this.getData();
    let templates;

    if (channelName === GLOBAL_CHANNEL_KEY) {
      templates = data.global || [];
    } else {
      const channel = data.channels.find(ch => ch.name === channelName);
      if (!channel) return false;
      templates = channel.data;
    }

    if (oldIndex < 0 || oldIndex >= templates.length || newIndex < 0 || newIndex >= templates.length) {
      return false;
    }

    const [removed] = templates.splice(oldIndex, 1);
    templates.splice(newIndex, 0, removed);

    return this.saveData(data);
  },

  // エイリアスを設定
  setAlias(channelName, index, alias) {
    const data = this.getData();
    let template;

    if (channelName === GLOBAL_CHANNEL_KEY) {
      if (!data.global || !data.global[index]) return false;
      template = data.global[index];
    } else {
      const channel = data.channels.find(ch => ch.name === channelName);
      if (!channel || !channel.data[index]) return false;
      template = channel.data[index];
    }

    template.alias = alias;
    return this.saveData(data);
  },

  // エイリアスを削除
  removeAlias(channelName, index) {
    const data = this.getData();
    let template;

    if (channelName === GLOBAL_CHANNEL_KEY) {
      if (!data.global || !data.global[index]) return false;
      template = data.global[index];
    } else {
      const channel = data.channels.find(ch => ch.name === channelName);
      if (!channel || !channel.data[index]) return false;
      template = channel.data[index];
    }

    delete template.alias;
    return this.saveData(data);
  },

  generateCaption(content) {
    return content.map(item => {
      if (typeof item === "string") return item;
      if (typeof item === "object" && item.alt) return `[${item.alt}]`;
      return "";
    }).join("").slice(0, 50);
  },

  getTemplatesForChannel(channelName) {
    const data = this.getData();
    const result = { channel: [], global: [] };

    if (data.global) {
      result.global = data.global.map((t, i) => ({ ...t, index: i, isGlobal: true }));
    }

    if (channelName) {
      const channel = data.channels.find(ch => ch.name === channelName);
      if (channel) {
        result.channel = channel.data.map((t, i) => ({ ...t, index: i, isGlobal: false }));
      }
    }

    return result;
  }
};

// スタンプ照合: テンプレートの部品を、入力欄の insertText に渡す 1 本の文字列へ組み立てる。
// insertText は文字列中の ":shortcut:" をスタンプ画像（送信時は emojiId）に変換するので、
// ピッカーに描画されていないスタンプも入れられる。部品ごとに insertText を呼ぶと、
// 入力欄にフォーカスが無いとき順序が逆になるため、必ず 1 回で渡す。
const EmojiResolver = {
  /**
   * そのチャットで使えるスタンプ一覧（Unicode 絵文字を含む）を読む。読めなければ null。
   * @param {Document} doc
   * @returns {Array<object>|null}
   */
  readCatalog(doc) {
    try {
      const input = doc.querySelector("yt-live-chat-text-input-field-renderer#input");
      const fromManager = input && input.emojiManager && input.emojiManager.emojis;
      if (Array.isArray(fromManager) && fromManager.length > 0) return fromManager;

      const renderer = doc.querySelector("yt-live-chat-renderer");
      const data = renderer && (renderer.__data || renderer.data);
      const fromData = data && data.emojis;
      if (Array.isArray(fromData) && fromData.length > 0) return fromData;
    } catch (e) {
      // YouTube 内部構造の変化。呼び出し側が旧方式へ切り替える
    }
    return null;
  },

  /**
   * @param {Array<object>} catalog
   * @returns {{ byId: Map<string, object>, byName: Map<string, object> }}
   */
  buildIndex(catalog) {
    const byId = new Map();
    const byName = new Map();
    const addName = (name, entry) => {
      if (typeof name !== "string" || !name) return;
      const key = this.normalizeName(name);
      if (key && !byName.has(key)) byName.set(key, entry);
    };
    for (const entry of catalog) {
      if (!entry || typeof entry !== "object" || !entry.emojiId) continue;
      byId.set(entry.emojiId, entry);
      const a11y = entry.image && entry.image.accessibility && entry.image.accessibility.accessibilityData;
      addName(a11y && a11y.label, entry);
      (Array.isArray(entry.shortcuts) ? entry.shortcuts : []).forEach(s => addName(s, entry));
    }
    return { byId, byName };
  },

  /** ":Name:" / "name" を同じキーにそろえる */
  normalizeName(name) {
    return name.trim().replace(/^:/, "").replace(/:$/, "").toLowerCase();
  },

  isUnicodeEmoji(text) {
    return typeof text === "string" && /\p{Extended_Pictographic}/u.test(text);
  },

  /**
   * @param {{ alt: string, emojiId?: string }} part
   * @param {{ byId: Map<string, object>, byName: Map<string, object> }} index
   * @returns {{ token: string } | { skip: "locked" | "missing" }}
   */
  resolvePart(part, index) {
    const alt = typeof part.alt === "string" ? part.alt : "";
    const entry =
      (part.emojiId && index.byId.get(part.emojiId)) ||
      index.byId.get(alt) ||
      (alt && index.byName.get(this.normalizeName(alt))) ||
      null;

    if (!entry) {
      return this.isUnicodeEmoji(alt) ? { token: alt } : { skip: "missing" };
    }
    if (entry.isLocked === true) return { skip: "locked" };
    if (!entry.isCustomEmoji) return { token: entry.emojiId };
    const shortcut = Array.isArray(entry.shortcuts) ? entry.shortcuts[0] : "";
    return shortcut ? { token: shortcut } : { skip: "missing" };
  },

  /**
   * @param {Array<string | { alt: string, src?: string, emojiId?: string }>} content
   * @param {{ byId: Map<string, object>, byName: Map<string, object> }} index
   * @returns {{ text: string, skipped: Array<{ name: string, reason: "locked" | "missing" }> }}
   */
  buildInsertion(content, index) {
    let text = "";
    const skipped = [];
    for (const part of Array.isArray(content) ? content : []) {
      if (typeof part === "string") {
        text += part;
        continue;
      }
      if (!part || typeof part !== "object") continue;
      const result = this.resolvePart(part, index);
      if ("token" in result) {
        text += result.token;
      } else {
        skipped.push({ name: part.alt || part.emojiId || "?", reason: result.skip });
      }
    }
    return { text, skipped };
  }
};

// CCPPP機能（絵文字自動変換）
const CCPPP = {
  enabled: true,
  emojiMap: new Map(),
  observer: null,

  init(iframe) {
    this.enabled = false; // Settings.get().ccpppEnabled; 機能オフの要望により無効化
    if (!this.enabled) return;

    // iframe.contentDocument が null の場合は初期化をスキップ
    if (!iframe.contentDocument) {
      // console.warn("CCPPP: iframe.contentDocument is null, skipping init");
      return;
    }

    this.buildEmojiMap(iframe);
    this.observeInput(iframe);
  },

  buildEmojiMap(iframe) {
    if (!iframe.contentDocument) {
      // console.warn("CCPPP: iframe.contentDocument is null, skipping buildEmojiMap");
      return;
    }

    const emojis = Utils.safeQuerySelectorAll(
      iframe.contentDocument,
      "tp-yt-iron-pages #categories img[alt]"
    );

    emojis.forEach(emoji => {
      if (emoji.alt) {
        this.emojiMap.set(emoji.alt, emoji.src);
      }
    });

    console.log(`CCPPP: ${this.emojiMap.size} 個の絵文字を検出`);
  },

  observeInput(iframe) {
    if (!iframe.contentDocument) {
      // console.warn("CCPPP: iframe.contentDocument is null, skipping observeInput");
      return;
    }

    const inputField = Utils.safeQuerySelector(
      iframe.contentDocument,
      "yt-live-chat-text-input-field-renderer#input #input"
    );

    if (!inputField) return;

    if (this.observer) this.observer.disconnect();

    this.observer = new MutationObserver(
      Utils.debounce(() => this.processInput(iframe), 300)
    );

    this.observer.observe(inputField, {
      childList: true,
      characterData: true,
      subtree: true
    });

    // 初回チェック
    this.processInput(iframe);
  },

  processInput(iframe) {
    if (!this.enabled) return;

    if (!iframe.contentDocument) {
      // console.warn("CCPPP: iframe.contentDocument is null, skipping processInput");
      return;
    }

    const inputField = Utils.safeQuerySelector(
      iframe.contentDocument,
      "yt-live-chat-text-input-field-renderer#input #input"
    );

    if (!inputField) return;

    // テキストノードを検索（iframe内のdocumentを使用）
    const textNodes = [];
    const walker = iframe.contentDocument.createTreeWalker(
      inputField,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );

    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    // 各テキストノードで絵文字名を検索
    textNodes.forEach(textNode => {
      const text = textNode.textContent;
      const regex = /:([^:\s]+):/g;
      let match;
      let lastIndex = 0;
      const fragments = [];
      let hasEmoji = false;

      while ((match = regex.exec(text)) !== null) {
        const emojiName = match[1];
        if (this.emojiMap.has(emojiName)) {
          hasEmoji = true;
          // マッチ前のテキスト
          if (match.index > lastIndex) {
            fragments.push(iframe.contentDocument.createTextNode(text.slice(lastIndex, match.index)));
          }
          // 絵文字ボタン
          const btn = this.createEmojiButton(emojiName, iframe);
          fragments.push(btn);
          lastIndex = match.index + match[0].length;
        }
      }

      if (hasEmoji) {
        // 残りのテキスト
        if (lastIndex < text.length) {
          fragments.push(iframe.contentDocument.createTextNode(text.slice(lastIndex)));
        }
        // ノードを置換
        const parent = textNode.parentNode;
        fragments.forEach(frag => parent.insertBefore(frag, textNode));
        parent.removeChild(textNode);
      }
    });
  },

  createEmojiButton(emojiName, iframe) {
    const btn = iframe.contentDocument.createElement("button");
    btn.className = "ccppp-emoji-btn";
    btn.textContent = `:${emojiName}:`;
    btn.style.cssText = `
            background: #ff9800;
            color: white;
            border: none;
            border-radius: 4px;
            padding: 1px 4px;
            margin: 0 2px;
            cursor: pointer;
            font-size: 11px;
    `;

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const categories = Utils.safeQuerySelector(
        iframe.contentDocument,
        "tp-yt-iron-pages #categories"
      );
      if (categories) {
        const emojiBtn = Utils.safeQuerySelector(categories, `[alt="${emojiName}"]`);
        if (emojiBtn) {
          emojiBtn.click();
          btn.remove();
        }
      }
    });

    return btn;
  },

  toggle(enabled) {
    this.enabled = enabled;
    Settings.set("ccpppEnabled", enabled);
  }
};

// UI管理
const UI = {
  currentIframe: null,
  managementModal: null,

  sanitizeCssValue(value, fallback = "") {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    if (/^[a-zA-Z0-9\s().,%:+\-_/]+$/.test(trimmed)) {
      return trimmed;
    }
    return fallback;
  },

  buildDynamicIframeStyles(settings) {
    const safe = (value, fallback = "") => this.sanitizeCssValue(value, fallback);
    const chunks = [];

    if (settings.hideEmojiCategoryTitles) {
      chunks.push(`
        yt-formatted-string#title.yt-emoji-picker-category-renderer,
        yt-formatted-string#title.yt-emoji-picker-upsell-category-renderer {
          display: none !important;
        }
      `);
    }

    if (settings.hideEmojiSearch) {
      chunks.push(`
        #search-panel,
        #category-buttons {
          display: none !important;
        }
      `);
    }

    if (settings.hideChatTopBanner) {
      chunks.push(`
        yt-live-chat-header-renderer {
          display: none !important;
        }
      `);
    }

    if (settings.customInputPanelPosition) {
      const width = safe(settings.chatPanelPagesWidth, "var(--my-chat-panel-pages-width)");
      const height = safe(settings.chatPanelPagesHeight, "var(--my-chat-panel-pages-height)");
      const maxHeight = safe(settings.chatPanelPagesMaxHeight, "initial");
      const maxWidth = safe(settings.chatPanelPagesMaxWidth, "450px");
      const minWidth = safe(settings.chatPanelPagesMinWidth, "300px");
      const right = safe(settings.chatPanelPagesRight, "0");
      const left = safe(settings.chatPanelPagesLeft, "");

      chunks.push(`
        #contents #panel-pages {
          width: ${width};
          height: ${height};
          max-height: ${maxHeight};
          max-width: ${maxWidth};
          min-width: ${minWidth};
          right: ${right};
          position: fixed;
          border: none;
          ${left ? `left: ${left};` : ""}
        }
      `);
    }

    return chunks.join("\n");
  },

  applyDynamicIframeStyles(iframe) {
    if (!iframe?.contentDocument?.head) return;
    const styleId = "chat-helper-dynamic-styles";
    let styleTag = iframe.contentDocument.querySelector(`#${styleId}`);
    if (!styleTag) {
      styleTag = document.createElement("style");
      styleTag.id = styleId;
      iframe.contentDocument.head.appendChild(styleTag);
    }
    styleTag.textContent = this.buildDynamicIframeStyles(Settings.get());
  },

  readChatInput(iframe) {
    const inputElement = Utils.safeQuerySelector(
      iframe.contentDocument,
      "yt-live-chat-text-input-field-renderer#input #input"
    );
    if (!inputElement) {
      console.warn("入力欄が見つかりません。");
      return null;
    }

    const inputData = [];
    inputElement.childNodes.forEach(node => {
      if (node.nodeType === 3) {
        const text = node.textContent.trim();
        if (text) inputData.push(text);
      } else if (node.nodeType === 1 && node.alt) {
        const part = { alt: node.alt, src: node.src };
        // カスタムスタンプには YouTube が data-emoji-id を付ける。挿入時の照合キーとして保存する
        if (node.dataset && node.dataset.emojiId) part.emojiId = node.dataset.emojiId;
        inputData.push(part);
      }
    });

    return inputData;
  },

  insertTemplate(data, iframe) {
    const doc = iframe.contentDocument;
    const inputField = Utils.safeQuerySelector(doc, "yt-live-chat-text-input-field-renderer#input");

    if (!inputField) {
      console.warn("入力欄が見つかりません。");
      return;
    }

    const catalog = EmojiResolver.readCatalog(doc);
    if (!catalog || typeof inputField.insertText !== "function") {
      this.insertTemplateViaPicker(data, iframe, inputField);
      return;
    }

    const { text, skipped } = EmojiResolver.buildInsertion(data, EmojiResolver.buildIndex(catalog));
    if (text) inputField.insertText(text);
    this.showSkippedNotice(doc, skipped);
  },

  // 旧方式: スタンプ一覧が読めないとき（YouTube 内部構造の変化など）だけ使う
  insertTemplateViaPicker(data, iframe, inputField) {
    const categories = Utils.safeQuerySelector(iframe.contentDocument, "#input-panel tp-yt-iron-pages #categories");
    const skipped = [];

    data.forEach(item => {
      if (typeof item === "string") {
        inputField.insertText(item);
      } else if (typeof item === "object" && item.alt) {
        const button = categories && Utils.safeQuerySelector(categories, `[alt="${CSS.escape(item.alt)}"]`);
        if (button) {
          button.click();
        } else {
          skipped.push({ name: item.alt, reason: "missing" });
        }
      }
    });
    this.showSkippedNotice(iframe.contentDocument, skipped);
  },

  showSkippedNotice(doc, skipped) {
    if (!doc || !skipped || skipped.length === 0) return;

    const locked = skipped.filter(s => s.reason === "locked").map(s => s.name);
    const missing = skipped.filter(s => s.reason === "missing").map(s => s.name);
    const lines = [];
    if (locked.length) lines.push(`メンバー限定のため飛ばしました: ${locked.join(", ")}`);
    if (missing.length) lines.push(`このチャットでは使えないため飛ばしました: ${missing.join(", ")}`);

    const wrapper = doc.querySelector("#chat-helper-buttons");
    let notice = doc.querySelector("#chat-helper-skip-notice");
    if (!notice) {
      notice = doc.createElement("div");
      notice.id = "chat-helper-skip-notice";
      notice.setAttribute("role", "status");
      if (wrapper) {
        wrapper.insertAdjacentElement("afterend", notice);
      } else {
        doc.body.appendChild(notice);
      }
    }
    notice.textContent = lines.join("\n");
    clearTimeout(this.skipNoticeTimer);
    this.skipNoticeTimer = setTimeout(() => notice.remove(), 5000);
  },

  createButton(id, caption, handler, className = "") {
    const button = document.createElement("button");
    button.id = id;
    if (className) button.className = className;

    if (typeof caption === "string") {
      button.textContent = caption;
    } else if (Array.isArray(caption)) {
      caption.forEach(item => {
        if (typeof item === "string") {
          button.appendChild(document.createTextNode(item));
        } else if (typeof item === "object" && item.src) {
          const img = document.createElement("img");
          img.src = item.src;
          img.alt = item.alt || "";
          button.appendChild(img);
        }
      });
    }

    button.addEventListener("click", handler);
    return button;
  },

  setupChatButtons(iframe) {
    this.currentIframe = iframe;

    // iframe.contentDocument が null の場合は早期リターン
    if (!iframe.contentDocument) {
      console.warn("iframe.contentDocument is null, skipping setupChatButtons");
      return;
    }

    /* emoji load */
    const emojiButton = Utils.safeQuerySelector(
      iframe.contentDocument,
      "#emoji-picker-button button, yt-live-chat-icon-toggle-button-renderer button"
    );
    if (!emojiButton) {
      console.log("絵文字ボタンが見つかりません。");
      return;
    }
    emojiButton.click();
    emojiButton.click();
    console.log("スタンプを自動読み込みしました。");

    const chatContainer = Utils.safeQuerySelector(
      iframe.contentDocument,
      "#chat-messages #input-panel #container"
    );
    const chatContainerTop = Utils.safeQuerySelector(
      iframe.contentDocument,
      "#chat-messages #input-panel #container > #top"
    );
    // #top が無いのは入力欄が出ていない状態（メンバー限定モード等）。ボタンは付けずに戻る。
    // 視聴ページ側の経路は DOM 変化のたびに再試行するので、入力欄が出れば付く
    if (!chatContainer || !chatContainerTop) return;

    const existingWrapper = Utils.safeQuerySelector(iframe.contentDocument, "#chat-helper-buttons");
    if (existingWrapper) existingWrapper.remove();

    const buttonWrapper = document.createElement("div");
    buttonWrapper.id = "chat-helper-buttons";

    const channelInfo = Utils.getChannelInfo();
    const templates = Storage.getTemplatesForChannel(channelInfo?.name);
    // どの内容で描いたかを文書に残す（listenForDataChanges が同じ内容の再描画を飛ばすため）
    iframe.contentDocument.__chatHelperRenderedData = localStorage.getItem(STORAGE_KEY);

    // 再描画で開いていたグループは閉じる（中身の index が変わりうるため）
    this.closeGroupPopover(iframe.contentDocument);

    // グローバル → チャンネル別の順。同じグループのテンプレートは 1 つのグループボタンにまとめる
    const scopes = [
      { entries: templates.global, channelName: GLOBAL_CHANNEL_KEY, isGlobal: true },
      { entries: templates.channel, channelName: channelInfo?.name, isGlobal: false }
    ];
    scopes.forEach(({ entries, channelName, isGlobal }) => {
      this.buildButtonLayout(entries).forEach(item => {
        const btn = item.type === "group"
          ? this.createGroupButton(item, channelName, iframe, isGlobal)
          : this.createTemplateButton(item.entry, item.entry.index, channelName, iframe, isGlobal);
        buttonWrapper.appendChild(btn);
      });
    });

    // 保存ボタン（チャンネル用）
    const saveButton = this.createButton("save-channel-btn", "Save", () => {
      const data = this.readChatInput(iframe);
      if (data && data.length > 0) {
        Storage.saveTemplate(data, false);
        this.setupChatButtons(iframe);
      }
    }, "save-btn");
    buttonWrapper.appendChild(saveButton);

    // chatContainer.appendChild(buttonWrapper);
    chatContainerTop.insertAdjacentElement("afterend", buttonWrapper);

    // ドラッグ＆ドロップを設定
    this.setupButtonDragAndDrop(iframe);

    // 送信ボタンクリック時にフォーカスを維持する設定
    this.setupFocusKeeper(iframe);
  },

  /**
   * ボタン列の並びを作る。グループ名を持つテンプレートは、そのグループの最初のメンバーの位置に
   * グループ 1 つとしてまとめる。メンバーは保存配列での index を保つ。
   * @param {Array<object>} entries getTemplatesForChannel の要素（index 付き）
   * @returns {Array<{ type: "template", entry: object } | { type: "group", name: string, members: Array<object> }>}
   */
  buildButtonLayout(entries) {
    const layout = [];
    const groups = new Map();
    (entries || []).forEach(entry => {
      const name = typeof entry.group === "string" ? entry.group.trim() : "";
      if (!name) {
        layout.push({ type: "template", entry });
        return;
      }
      if (!groups.has(name)) {
        const group = { type: "group", name, members: [] };
        groups.set(name, group);
        layout.push(group);
      }
      groups.get(name).members.push(entry);
    });
    return layout;
  },

  createGroupButton(group, channelName, iframe, isGlobal) {
    const doc = iframe.contentDocument;
    const btn = doc.createElement("button");
    btn.className = isGlobal ? "group-btn global" : "group-btn";
    btn.dataset.groupName = group.name;
    btn.dataset.isGlobal = isGlobal;
    btn.setAttribute("aria-expanded", "false");
    btn.title = `${group.name}（${group.members.length} 件）`;

    const label = doc.createElement("span");
    label.className = "group-label";
    label.textContent = group.name;
    const count = doc.createElement("span");
    count.className = "group-count";
    count.textContent = String(group.members.length);
    btn.append(label, count);

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = btn.getAttribute("aria-expanded") === "true";
      this.closeGroupPopover(doc);
      if (!isOpen) this.openGroupPopover(btn, group, channelName, iframe, isGlobal);
    });

    btn.oncontextmenu = (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.showGroupContextMenu(event, group.name, channelName, iframe);
      return false;
    };

    return btn;
  },

  openGroupPopover(groupBtn, group, channelName, iframe, isGlobal) {
    const doc = iframe.contentDocument;
    const wrapper = doc.querySelector("#chat-helper-buttons");
    if (!wrapper) return;

    const popover = doc.createElement("div");
    popover.id = "chat-helper-group-popover";
    popover.className = isGlobal ? "global" : "";
    popover.setAttribute("role", "group");
    popover.setAttribute("aria-label", group.name);

    const title = doc.createElement("div");
    title.className = "group-popover-title";
    title.textContent = group.name;
    popover.appendChild(title);

    const list = doc.createElement("div");
    list.className = "group-popover-list";
    group.members.forEach(entry => {
      const btn = this.createTemplateButton(entry, entry.index, channelName, iframe, isGlobal);
      // 入れたら閉じる（insertTemplate は createButton の click で先に走る）
      btn.addEventListener("click", () => this.closeGroupPopover(doc));
      list.appendChild(btn);
    });
    popover.appendChild(list);

    // body 直下に置く。ボタン列（z-index: 1）の中に置くと、入力欄（#top, z-index: 200）の下に潜る
    doc.body.appendChild(popover);
    this.bindDragAndDrop(popover, iframe);
    groupBtn.setAttribute("aria-expanded", "true");
    this.positionGroupPopover(popover, groupBtn, wrapper, iframe);

    // 外側クリックで閉じる。グループボタン自身のクリックは上の handler が開閉する
    const onOutside = (e) => {
      if (popover.contains(e.target) || groupBtn.contains(e.target)) return;
      if (doc.querySelector("#chat-helper-context-menu, #chat-helper-group-dialog")) return;
      this.closeGroupPopover(doc);
    };
    this.groupPopoverOutsideHandler = onOutside;
    doc.addEventListener("mousedown", onOutside, true);
  },

  // 下向きに開く。下に収まらず上の方が広いときだけ上向きにする（入力欄を上に置く使い方が前提）
  positionGroupPopover(popover, groupBtn, wrapper, iframe) {
    const viewportHeight = iframe.contentWindow.innerHeight;
    const wrapperRect = wrapper.getBoundingClientRect();
    const btnRect = groupBtn.getBoundingClientRect();
    const gap = 4;

    popover.style.left = `${wrapperRect.left}px`;
    popover.style.width = `${wrapperRect.width}px`;

    const spaceBelow = viewportHeight - btnRect.bottom - gap;
    const spaceAbove = btnRect.top - gap;
    const height = popover.getBoundingClientRect().height;
    const openUp = height > spaceBelow && spaceAbove > spaceBelow;

    if (openUp) {
      popover.style.bottom = `${viewportHeight - btnRect.top + gap}px`;
      popover.style.maxHeight = `${Math.max(spaceAbove, 80)}px`;
    } else {
      popover.style.top = `${btnRect.bottom + gap}px`;
      popover.style.maxHeight = `${Math.max(spaceBelow, 80)}px`;
    }
    popover.dataset.direction = openUp ? "up" : "down";
  },

  closeGroupPopover(doc) {
    if (!doc) return;
    const popover = doc.querySelector("#chat-helper-group-popover");
    if (popover) popover.remove();
    doc.querySelectorAll("#chat-helper-buttons .group-btn[aria-expanded='true']")
      .forEach(btn => btn.setAttribute("aria-expanded", "false"));
    if (this.groupPopoverOutsideHandler) {
      doc.removeEventListener("mousedown", this.groupPopoverOutsideHandler, true);
      this.groupPopoverOutsideHandler = null;
    }
  },

  setupFocusKeeper(iframe) {
    if (!iframe.contentDocument) return;

    const inputPanel = Utils.safeQuerySelector(iframe.contentDocument, "#input-panel");
    if (!inputPanel) return;

    if (inputPanel.dataset.focusKeeperAdded) return;
    inputPanel.dataset.focusKeeperAdded = "true";

    inputPanel.addEventListener("click", (e) => {
      // e.composedPath() を使用して、Shadow DOM内の要素やクリック直後に削除された要素のパスを取得
      const path = e.composedPath ? e.composedPath() : [];
      let shouldRefocus = false;

      for (const el of path) {
        if (!el || !el.tagName) continue;
        
        const tagName = el.tagName.toLowerCase();
        const id = el.id || '';
        const ariaLabel = el.getAttribute ? el.getAttribute('aria-label') : '';

        // 1. 送信ボタンの判定
        if (id === 'send-button' || (ariaLabel && (ariaLabel.includes('送信') || ariaLabel.includes('Send')))) {
          shouldRefocus = true;
          break;
        }

        // 2. スタンプ（絵文字）の判定
        if (tagName === 'yt-emoji-picker-category-renderer') {
          shouldRefocus = true;
          break;
        }
        
        // 3. 当拡張機能が追加したテンプレートボタンの判定
        if (el.classList && el.classList.contains('template-btn')) {
          shouldRefocus = true;
          break;
        }
      }

      if (shouldRefocus) {
        const inputField = Utils.safeQuerySelector(
          iframe.contentDocument,
          "yt-live-chat-text-input-field-renderer#input #input"
        );
        if (inputField) {
          // 少し待ってからフォーカス（送信処理やスタンプ挿入が完了するのを待つ）
          setTimeout(() => {
            inputField.focus();
          }, 100);
          
          // 念のため、さらに少し遅れてもう一度フォーカス
          setTimeout(() => {
            inputField.focus();
          }, 300);
        }
      }
    });
  },

  createTemplateButton(entry, index, channelName, iframe, isGlobal) {
    // エイリアスがある場合はそれを表示、なければ元のコンテンツを表示
    const displayContent = entry.alias || entry.content;
    const hasAlias = !!entry.alias;

    let className = isGlobal ? "template-btn global draggable" : "template-btn draggable";
    if (hasAlias) {
      className += " aliased";
    }

    const btn = this.createButton(
      `template-btn-${isGlobal ? "g" : "c"}-${index}`,
      displayContent,
      () => this.insertTemplate(entry.content, iframe),
      className
    );

    // ドラッグ可能にする
    btn.draggable = true;
    btn.dataset.channelName = channelName;
    btn.dataset.index = index;
    btn.dataset.isGlobal = isGlobal;

    // 右クリックメニュー
    btn.oncontextmenu = (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.showContextMenu(event, channelName, index, iframe, isGlobal);
      return false;
    };

    return btn;
  },

  // ドラッグで並べ替える。ドロップ先テンプレートの位置（保存配列の index）へ移す。
  // グループで一部のボタンが隠れていても位置がずれないよう、画面上の並び順は使わない。
  // 要素ごとではなくコンテナ（ボタン列・グループのポップオーバー）でまとめて受ける。
  // ドラッグ中のボタンは UI 側に持つので、ポップオーバーとボタン列の間でも並べ替えられる
  setupButtonDragAndDrop(iframe) {
    const wrapper = Utils.safeQuerySelector(iframe.contentDocument, "#chat-helper-buttons");
    if (wrapper) this.bindDragAndDrop(wrapper, iframe);
  },

  bindDragAndDrop(container, iframe) {
    const doc = iframe.contentDocument;
    const wrapper = container;
    const dragged = () => this.draggedTemplateBtn;
    const targetOf = (e) => {
      const btn = e.target.closest && e.target.closest("button.draggable");
      const draggedBtn = dragged();
      if (!btn || !draggedBtn || btn === draggedBtn) return null;
      // 同じ範囲（グローバル／チャンネル別）のみ並べ替え可能
      return btn.dataset.isGlobal === draggedBtn.dataset.isGlobal ? btn : null;
    };
    const clearMarks = () => doc.querySelectorAll(".drop-before, .drop-after")
      .forEach(el => el.classList.remove("drop-before", "drop-after"));

    wrapper.addEventListener("dragstart", (e) => {
      const btn = e.target.closest && e.target.closest("button.draggable");
      if (!btn) return;
      this.draggedTemplateBtn = btn;
      btn.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      if (doc.body) doc.body.style.cursor = "grabbing";
    });

    wrapper.addEventListener("dragend", () => {
      if (dragged()) dragged().classList.remove("dragging");
      this.draggedTemplateBtn = null;
      clearMarks();
      if (doc.body) doc.body.style.cursor = "";
    });

    wrapper.addEventListener("dragover", (e) => {
      const target = targetOf(e);
      if (!target) return;
      e.preventDefault();
      clearMarks();
      const before = Number(dragged().dataset.index) > Number(target.dataset.index);
      target.classList.add(before ? "drop-before" : "drop-after");
    });

    wrapper.addEventListener("drop", (e) => {
      const target = targetOf(e);
      if (!target) return;
      e.preventDefault();
      clearMarks();

      const draggedBtn = dragged();
      const channelName = draggedBtn.dataset.channelName;
      const oldIndex = Number(draggedBtn.dataset.index);
      const newIndex = Number(target.dataset.index);
      if (oldIndex !== newIndex && Number.isInteger(newIndex)) {
        // ポップオーバー内で並べ替えたら、再描画のあと同じグループを開き直す
        const reopenGroup = container.id === "chat-helper-group-popover" ? container.getAttribute("aria-label") : null;
        Storage.reorderTemplate(channelName, oldIndex, newIndex);
        this.setupChatButtons(iframe);
        if (reopenGroup) {
          const groupBtn = Array.from(doc.querySelectorAll("#chat-helper-buttons .group-btn"))
            .find(b => b.dataset.groupName === reopenGroup && b.dataset.isGlobal === draggedBtn.dataset.isGlobal);
          if (groupBtn) groupBtn.click();
        }
      }
    });
  },

  // 別名入力ダイアログを表示
  showAliasInputDialog(event, template, channelName, index, iframe) {
    if (!iframe?.contentDocument?.body) return;
    if (!template || !Array.isArray(template.content)) return;

    // 既存のダイアログを削除
    const existingDialog = iframe.contentDocument.querySelector("#chat-helper-alias-dialog");
    if (existingDialog) existingDialog.remove();

    const dialog = iframe.contentDocument.createElement("div");
    dialog.id = "chat-helper-alias-dialog";
    dialog.style.cssText = `
      position: fixed;
      background: white;
      border: 2px solid #ff9800;
      box-shadow: 2px 2px 10px rgba(0, 0, 0, 0.3);
      border-radius: 4px;
      z-index: 10001;
      padding: 12px;
      min-width: 250px;
    `;

    // タイトル
    const title = iframe.contentDocument.createElement("div");
    title.textContent = "別名を入力してください";
    title.style.cssText = "font-weight: bold; margin-bottom: 8px; font-size: 14px;";
    dialog.appendChild(title);

    // 入力フィールド（contenteditable）
    const inputField = iframe.contentDocument.createElement("div");
    inputField.contentEditable = true;
    inputField.style.cssText = `
      border: 1px solid #ccc;
      border-radius: 3px;
      padding: 6px;
      min-height: 30px;
      margin-bottom: 8px;
      background: white;
      overflow-x: auto;
      white-space: nowrap;
    `;

    // 元のコンテンツを表示（スタンプ含む）
    template.content.forEach(item => {
      if (typeof item === "string") {
        inputField.appendChild(iframe.contentDocument.createTextNode(item));
      } else if (typeof item === "object" && item.src) {
        const img = iframe.contentDocument.createElement("img");
        img.src = item.src;
        img.alt = item.alt || "";
        img.style.cssText = "height: 18px; width: 18px; vertical-align: middle;";
        inputField.appendChild(img);
      }
    });

    dialog.appendChild(inputField);

    // ボタンエリア
    const buttonArea = iframe.contentDocument.createElement("div");
    buttonArea.style.cssText = "display: flex; gap: 8px; justify-content: flex-end;";

    // OKボタン
    const okBtn = iframe.contentDocument.createElement("button");
    okBtn.textContent = "OK";
    okBtn.style.cssText = "background: #4caf50; color: white; border: none; padding: 6px 12px; border-radius: 3px; cursor: pointer;";
    okBtn.addEventListener("click", () => {
      // 入力内容を取得（テキストとスタンプ絵文字を含む配列）
      const aliasContent = [];
      inputField.childNodes.forEach(node => {
        if (node.nodeType === 3) { // テキストノード
          const text = node.textContent;
          if (text) aliasContent.push(text);
        } else if (node.nodeType === 1 && node.tagName === "IMG") { // imgタグ
          aliasContent.push({ alt: node.alt, src: node.src });
        }
      });

      if (aliasContent.length > 0) {
        Storage.setAlias(channelName, index, aliasContent);
        this.setupChatButtons(iframe);
      }
      dialog.remove();
    });

    // キャンセルボタン
    const cancelBtn = iframe.contentDocument.createElement("button");
    cancelBtn.textContent = "キャンセル";
    cancelBtn.style.cssText = "background: #ccc; color: black; border: none; padding: 6px 12px; border-radius: 3px; cursor: pointer;";
    cancelBtn.addEventListener("click", () => {
      dialog.remove();
    });

    buttonArea.appendChild(cancelBtn);
    buttonArea.appendChild(okBtn);
    dialog.appendChild(buttonArea);

    // ダイアログを表示
    iframe.contentDocument.body.appendChild(dialog);

    // コンテキストメニューの近くに配置
    dialog.style.left = `${event.clientX}px`;
    dialog.style.top = `${event.clientY}px`;

    // 画面外に出ないように調整
    const dialogRect = dialog.getBoundingClientRect();
    const iframeWidth = iframe.contentWindow.innerWidth;
    const iframeHeight = iframe.contentWindow.innerHeight;

    if (dialogRect.right > iframeWidth) {
      dialog.style.left = `${iframeWidth - dialogRect.width - 10}px`;
    }
    if (dialogRect.bottom > iframeHeight) {
      dialog.style.top = `${iframeHeight - dialogRect.height - 10}px`;
    }

    // フォーカスを設定
    inputField.focus();

    // Enterキーで確定
    inputField.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        okBtn.click();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelBtn.click();
      }
    });

    // ダイアログ外クリックで閉じる
    const closeDialog = (e) => {
      if (!dialog.contains(e.target)) {
        dialog.remove();
      }
    };

    setTimeout(() => {
      iframe.contentDocument.addEventListener("click", closeDialog, { once: true });
      document.addEventListener("click", closeDialog, { once: true });
    }, 100);
  },

  showContextMenu(event, channelName, index, iframe, isGlobal) {
    if (!iframe?.contentDocument?.body) return;

    // 既存のメニューを削除（iframe内と親ドキュメント両方）
    const existingMenu = iframe.contentDocument.querySelector("#chat-helper-context-menu");
    if (existingMenu) existingMenu.remove();
    const existingMenuParent = document.querySelector("#chat-helper-context-menu");
    if (existingMenuParent) existingMenuParent.remove();

    // 現在のテンプレートを取得してエイリアスがあるか確認
    const data = Storage.getData();
    let template;
    if (channelName === GLOBAL_CHANNEL_KEY) {
      template = data.global && data.global[index];
    } else {
      const channel = data.channels.find(ch => ch.name === channelName);
      template = channel && channel.data[index];
    }
    if (!template || !Array.isArray(template.content)) return;
    const hasAlias = template && template.alias;

    const menu = document.createElement("div");
    menu.id = "chat-helper-context-menu";
    menu.style.cssText = `
            position: fixed;
            background: white;
            border: 1px solid #ccc;
            box-shadow: 2px 2px 10px rgba(0, 0, 0, 0.3);
            border-radius: 4px;
            z-index: 10000;
            min-width: 140px;
    `;

    const toggleText = isGlobal ? "ローカルに移動" : "グローバルに移動";
    const aliasText = hasAlias ? "もとに戻す" : "別名表示";
    const groupName = typeof template.group === "string" ? template.group.trim() : "";
    const menuLabels = ["削除", toggleText, aliasText, "グループに入れる…"];
    if (groupName) menuLabels.push(`グループから外す（${groupName}）`);

    // DOM APIを使用してメニュー項目を作成（Trusted Types対応）
    menuLabels.forEach(label => {
      const item = document.createElement("div");
      item.className = "menu-item";
      item.textContent = label;
      item.style.cssText = "padding: 8px 12px; cursor: pointer; font-size: 14px;";
      menu.appendChild(item);
    });

    // エイリアスがある場合、元のテキストを表示（スタンプ絵文字含む）
    if (hasAlias) {
      const originalItem = document.createElement("div");
      originalItem.className = "menu-item-info";
      originalItem.style.cssText = "padding: 8px 12px; font-size: 12px; color: #666; background-color: #f9f9f9; border-top: 1px solid #eee;";

      // "元: "ラベル
      const label = document.createTextNode("元: ");
      originalItem.appendChild(label);

      // 元のコンテンツを表示（スタンプ絵文字含む）
      template.content.forEach(item => {
        if (typeof item === "string") {
          originalItem.appendChild(document.createTextNode(item));
        } else if (typeof item === "object" && item.src) {
          const img = document.createElement("img");
          img.src = item.src;
          img.alt = item.alt || "";
          img.style.cssText = "height: 16px; width: 16px; vertical-align: middle;";
          originalItem.appendChild(img);
        }
      });

      menu.appendChild(originalItem);
    }

    // メニューをiframe内に表示（座標計算がシンプルになる）
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;

    iframe.contentDocument.body.appendChild(menu);

    // メニューが画面外に出ないように調整
    const menuRect = menu.getBoundingClientRect();
    const iframeWidth = iframe.contentWindow.innerWidth;
    const iframeHeight = iframe.contentWindow.innerHeight;

    if (menuRect.right > iframeWidth) {
      menu.style.left = `${event.clientX - menuRect.width}px`;
    }
    if (menuRect.bottom > iframeHeight) {
      menu.style.top = `${event.clientY - menuRect.height}px`;
    }

    // ホバー効果
    menu.querySelectorAll(".menu-item").forEach(item => {
      item.addEventListener("mouseenter", () => {
        item.style.backgroundColor = "#f0f0f0";
      });
      item.addEventListener("mouseleave", () => {
        item.style.backgroundColor = "white";
      });
    });

    const menuItems = menu.querySelectorAll(".menu-item");

    // 削除
    menuItems[0].addEventListener("click", (e) => {
      e.stopPropagation();
      Storage.deleteTemplate(channelName, index);
      this.setupChatButtons(iframe);
      menu.remove();
    });

    // グローバル/ローカル切り替え
    menuItems[1].addEventListener("click", (e) => {
      e.stopPropagation();
      Storage.moveTemplate(channelName, index, !isGlobal);
      this.setupChatButtons(iframe);
      menu.remove();
    });

    // エイリアス設定/削除
    menuItems[2].addEventListener("click", (e) => {
      e.stopPropagation();
      menu.remove();

      if (hasAlias) {
        // エイリアスを削除
        Storage.removeAlias(channelName, index);
        this.setupChatButtons(iframe);
      } else {
        // エイリアスを設定（カスタムダイアログを表示）
        this.showAliasInputDialog(event, template, channelName, index, iframe);
      }
    });

    // グループに入れる
    menuItems[3].addEventListener("click", (e) => {
      e.stopPropagation();
      menu.remove();
      this.showGroupNameDialog(event, iframe, {
        title: "グループに入れる",
        initial: groupName,
        choices: Storage.getGroupNames(channelName).filter(name => name !== groupName),
        onSubmit: (name) => {
          Storage.setGroup(channelName, index, name);
          this.setupChatButtons(iframe);
        }
      });
    });

    // グループから外す
    if (groupName) {
      menuItems[4].addEventListener("click", (e) => {
        e.stopPropagation();
        Storage.setGroup(channelName, index, "");
        this.setupChatButtons(iframe);
        menu.remove();
      });
    }

    // メニュー外クリックで閉じる
    const closeMenu = () => {
      if (iframe.contentDocument.body.contains(menu)) {
        menu.remove();
      }
    };

    setTimeout(() => {
      iframe.contentDocument.addEventListener("click", closeMenu, { once: true });
      document.addEventListener("click", closeMenu, { once: true });
    }, 100);
  },

  // グループボタンの右クリックメニュー: 名前を変更／グループを解除
  showGroupContextMenu(event, groupName, channelName, iframe) {
    const doc = iframe?.contentDocument;
    if (!doc?.body) return;
    doc.querySelectorAll("#chat-helper-context-menu").forEach(el => el.remove());

    const menu = doc.createElement("div");
    menu.id = "chat-helper-context-menu";
    menu.className = "chat-helper-menu";

    const items = [
      {
        label: "名前を変更…",
        run: () => this.showGroupNameDialog(event, iframe, {
          title: "グループ名を変更",
          initial: groupName,
          choices: [],
          onSubmit: (name) => {
            Storage.renameGroup(channelName, groupName, name);
            this.setupChatButtons(iframe);
          }
        })
      },
      {
        label: "グループを解除（中身は残す）",
        run: () => {
          Storage.ungroup(channelName, groupName);
          this.setupChatButtons(iframe);
        }
      }
    ];
    items.forEach(({ label, run }) => {
      const item = doc.createElement("div");
      item.className = "menu-item";
      item.textContent = label;
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        menu.remove();
        run();
      });
      menu.appendChild(item);
    });

    doc.body.appendChild(menu);
    this.placeFloating(menu, event.clientX, event.clientY, iframe);

    setTimeout(() => {
      doc.addEventListener("click", () => menu.remove(), { once: true });
    }, 100);
  },

  /**
   * グループ名の入力ダイアログ。既存グループはボタンで選べ、新しい名前は入力して Enter / OK。
   * @param {MouseEvent} event 表示位置の基準
   * @param {object} iframe
   * @param {{ title: string, initial: string, choices: string[], onSubmit: (name: string) => void }} options
   */
  showGroupNameDialog(event, iframe, { title, initial, choices, onSubmit }) {
    const doc = iframe?.contentDocument;
    if (!doc?.body) return;
    doc.querySelectorAll("#chat-helper-group-dialog").forEach(el => el.remove());

    const dialog = doc.createElement("div");
    dialog.id = "chat-helper-group-dialog";
    dialog.className = "chat-helper-menu";

    const heading = doc.createElement("div");
    heading.className = "group-dialog-title";
    heading.textContent = title;
    dialog.appendChild(heading);

    const close = () => dialog.remove();
    const submit = (name) => {
      const trimmed = (name || "").trim();
      if (!trimmed) return;
      close();
      onSubmit(trimmed);
    };

    if (choices.length > 0) {
      const list = doc.createElement("div");
      list.className = "group-dialog-choices";
      choices.forEach(name => {
        const choice = doc.createElement("button");
        choice.type = "button";
        choice.textContent = name;
        choice.addEventListener("click", (e) => {
          e.stopPropagation();
          submit(name);
        });
        list.appendChild(choice);
      });
      dialog.appendChild(list);
    }

    const input = doc.createElement("input");
    input.type = "text";
    input.value = initial || "";
    input.placeholder = choices.length > 0 ? "新しいグループ名" : "グループ名";
    // YouTube のショートカットや入力欄に奪われないよう、キー入力はここで止める
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.isComposing) submit(input.value);
      if (e.key === "Escape") close();
    });
    dialog.appendChild(input);

    const actions = doc.createElement("div");
    actions.className = "group-dialog-actions";
    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = "キャンセル";
    cancel.addEventListener("click", (e) => {
      e.stopPropagation();
      close();
    });
    const ok = doc.createElement("button");
    ok.type = "button";
    ok.className = "primary";
    ok.textContent = "OK";
    ok.addEventListener("click", (e) => {
      e.stopPropagation();
      submit(input.value);
    });
    actions.append(cancel, ok);
    dialog.appendChild(actions);

    dialog.addEventListener("click", e => e.stopPropagation());
    doc.body.appendChild(dialog);
    this.placeFloating(dialog, event.clientX, event.clientY, iframe);
    input.focus();
    input.select();
  },

  // fixed 要素をクリック位置に置き、iframe の表示範囲からはみ出さないよう寄せる
  placeFloating(el, x, y, iframe) {
    const vw = iframe.contentWindow.innerWidth;
    const vh = iframe.contentWindow.innerHeight;
    const rect = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, vw - rect.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, vh - rect.height - 4))}px`;
  },

  showSettingsUI() {
    if (this.managementModal) this.managementModal.remove();

    const modal = document.createElement("div");
    modal.id = "chat-helper-management-modal";
    this.managementModal = modal;

    const data = Storage.getData();
    const channelInfo = Utils.getChannelInfo();
    const settings = Settings.get();

    modal.innerHTML = `
      <div class="modal-content">
        <div class="modal-header">
          <h2>YouTube Chat Helper 設定</h2>
          <button class="close-btn">×</button>
        </div>
        <div class="modal-body">
          <div class="tabs">
            <button class="tab active" data-tab="settings">設定</button>
            <button class="tab" data-tab="current">現在のチャンネル</button>
            <button class="tab" data-tab="global">グローバル</button>
            <button class="tab" data-tab="all">全チャンネル</button>
          </div>
          <div class="tab-content" id="tab-settings">
            <div class="settings-section">
              <h3>機能設定</h3>
              <label class="setting-item">
                <input type="checkbox" id="ccppp-toggle" ${settings.ccpppEnabled ? "checked" : ""}>
                <span>CCPPP（絵文字自動変換）を有効にする</span>
              </label>
              <p class="setting-desc">:emoji_name: 形式のテキストを自動的にクリック可能なボタンに変換します</p>

              <label class="setting-item">
                <input type="checkbox" id="autoload-toggle" ${settings.autoLoadStamps ? "checked" : ""}>
                <span>ページ読み込み時にスタンプを自動読み込み</span>
              </label>
              <p class="setting-desc">ページ読み込み時に絵文字ボタンを自動クリックしてスタンプを事前読み込みします</p>

              <label class="setting-item">
                <input type="checkbox" id="hide-emoji-titles-toggle" ${settings.hideEmojiCategoryTitles ? "checked" : ""}>
                <span>絵文字カテゴリタイトルを非表示</span>
              </label>

              <label class="setting-item">
                <input type="checkbox" id="hide-emoji-search-toggle" ${settings.hideEmojiSearch ? "checked" : ""}>
                <span>絵文字検索エリアを非表示</span>
              </label>

              <label class="setting-item">
                <input type="checkbox" id="hide-chat-header-toggle" ${settings.hideChatTopBanner ? "checked" : ""}>
                <span>チャットトップバナーを非表示</span>
              </label>

              <label class="setting-item">
                <input type="checkbox" id="panel-position-toggle" ${settings.customInputPanelPosition ? "checked" : ""}>
                <span>入力欄位置をカスタム配置</span>
              </label>
              <p class="setting-desc">詳細値（幅/高さ/left/right等）は拡張機能ポップアップで設定できます</p>
            </div>
          </div>
          <div class="tab-content hidden" id="tab-current"></div>
          <div class="tab-content hidden" id="tab-global"></div>
          <div class="tab-content hidden" id="tab-all"></div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // 設定の変更イベント
    modal.querySelector("#ccppp-toggle").addEventListener("change", (e) => {
      CCPPP.toggle(e.target.checked);
      if (e.target.checked && this.currentIframe) {
        CCPPP.init(this.currentIframe);
      }
    });

    modal.querySelector("#autoload-toggle").addEventListener("change", (e) => {
      Settings.set("autoLoadStamps", e.target.checked);
    });

    modal.querySelector("#hide-emoji-titles-toggle").addEventListener("change", (e) => {
      Settings.set("hideEmojiCategoryTitles", e.target.checked);
      if (this.currentIframe) this.applyDynamicIframeStyles(this.currentIframe);
    });

    modal.querySelector("#hide-emoji-search-toggle").addEventListener("change", (e) => {
      Settings.set("hideEmojiSearch", e.target.checked);
      if (this.currentIframe) this.applyDynamicIframeStyles(this.currentIframe);
    });

    modal.querySelector("#hide-chat-header-toggle").addEventListener("change", (e) => {
      Settings.set("hideChatTopBanner", e.target.checked);
      if (this.currentIframe) this.applyDynamicIframeStyles(this.currentIframe);
    });

    modal.querySelector("#panel-position-toggle").addEventListener("change", (e) => {
      Settings.set("customInputPanelPosition", e.target.checked);
      if (this.currentIframe) this.applyDynamicIframeStyles(this.currentIframe);
    });

    // タブ切り替え
    modal.querySelectorAll(".tab").forEach(tab => {
      tab.addEventListener("click", () => {
        modal.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
        modal.querySelectorAll(".tab-content").forEach(c => c.classList.add("hidden"));
        tab.classList.add("active");
        modal.querySelector(`#tab-${tab.dataset.tab}`).classList.remove("hidden");
      });
    });

    // 現在のチャンネルタブ
    const currentTab = modal.querySelector("#tab-current");
    if (channelInfo) {
      const channel = data.channels.find(ch => ch.name === channelInfo.name);
      if (channel && channel.data.length > 0) {
        currentTab.innerHTML = `<h3>${channelInfo.name}</h3>` + this.renderTemplateList(channel.name, channel.data, false);
      } else {
        currentTab.innerHTML = "<p>このチャンネルにはテンプレートがありません。</p>";
      }
    } else {
      currentTab.innerHTML = "<p>チャンネル情報を取得できません。</p>";
    }

    // グローバルタブ
    const globalTab = modal.querySelector("#tab-global");
    if (data.global && data.global.length > 0) {
      globalTab.innerHTML = this.renderTemplateList(GLOBAL_CHANNEL_KEY, data.global, true);
    } else {
      globalTab.innerHTML = "<p>グローバルテンプレートはありません。</p>";
    }

    // 全チャンネルタブ
    const allTab = modal.querySelector("#tab-all");
    if (data.channels.length > 0) {
      let html = "";
      data.channels.forEach(channel => {
        html += `<div class="channel-section">
                    <h3>${channel.name}</h3>
                    ${this.renderTemplateList(channel.name, channel.data, false)}
                </div>`;
      });
      allTab.innerHTML = html;
    } else {
      allTab.innerHTML = "<p>保存されたテンプレートはありません。</p>";
    }

    // 閉じるボタン
    modal.querySelector(".close-btn").addEventListener("click", () => {
      modal.remove();
      this.managementModal = null;
    });

    // モーダル外クリックで閉じる
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        modal.remove();
        this.managementModal = null;
      }
    });

    this.setupDragAndDrop(modal);
    this.setupDeleteButtons(modal);
  },

  renderTemplateList(channelName, templates, isGlobal) {
    return `<ul class="template-list" data-channel="${channelName}">
            ${templates.map((t, i) => {
              const caption = t.caption || Storage.generateCaption(t.content);
              // aliasが配列の場合はgenerateCaptionで文字列に変換、文字列の場合はそのまま使用
              const aliasText = t.alias
                ? (Array.isArray(t.alias) ? Storage.generateCaption(t.alias) : t.alias)
                : null;
              const displayText = aliasText
                ? `<span class="alias-indicator">📝 ${this.escapeHtml(aliasText)}</span><span class="original-caption">(${this.escapeHtml(caption)})</span>`
                : this.escapeHtml(caption);
              return `
    <li class="template-item${t.alias ? ' has-alias' : ''}" draggable="true" data-index="${i}">
    <span class="drag-handle">☰</span>
    <span class="template-caption">${displayText}</span>
    <span class="template-time">${new Date(t.timestamp).toLocaleString()}</span>
    <button class="delete-template-btn" data-channel="${channelName}" data-index="${i}">削除</button>
    </li>
    `;
            }).join("")}
        </ul>`;
  },

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  },

  setupDragAndDrop(modal) {
    let draggedItem = null;
    let draggedChannel = null;
    let draggedIndex = null;

    modal.querySelectorAll(".template-item").forEach(item => {
      item.addEventListener("dragstart", (e) => {
        draggedItem = item;
        draggedChannel = item.closest(".template-list").dataset.channel;
        draggedIndex = parseInt(item.dataset.index);
        item.classList.add("dragging");
      });

      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        draggedItem = null;
      });

      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (draggedItem && draggedItem !== item) {
          const list = item.closest(".template-list");
          if (list.dataset.channel === draggedChannel) {
            const rect = item.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            if (e.clientY < midY) {
              list.insertBefore(draggedItem, item);
            } else {
              list.insertBefore(draggedItem, item.nextSibling);
            }
          }
        }
      });

      item.addEventListener("drop", () => {
        if (draggedItem && draggedChannel) {
          const items = Array.from(item.closest(".template-list").children);
          const actualNewIndex = items.indexOf(draggedItem);

          if (draggedIndex !== actualNewIndex) {
            Storage.reorderTemplate(draggedChannel, draggedIndex, actualNewIndex);
            if (this.currentIframe) {
              this.setupChatButtons(this.currentIframe);
            }
            items.forEach((li, idx) => li.dataset.index = idx);
          }
        }
      });
    });
  },

  setupDeleteButtons(modal) {
    modal.querySelectorAll(".delete-template-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const channel = btn.dataset.channel;
        const index = parseInt(btn.dataset.index);
        if (confirm("このテンプレートを削除しますか？")) {
          Storage.deleteTemplate(channel, index);
          if (this.currentIframe) {
            this.setupChatButtons(this.currentIframe);
          }
          this.showSettingsUI();
        }
      });
    });
  },

  addStyles(iframe) {
    // iframe.contentDocument が null の場合は早期リターン（クロスオリジンまたは未ロードの場合）
    if (!iframe.contentDocument) {
      console.warn("iframe.contentDocument is null, skipping addStyles");
      return;
    }

    const styleId = "chat-helper-styles";
    if (!iframe.contentDocument.querySelector(`#${styleId}`)) {
      const styleTag = document.createElement("style");
      styleTag.id = styleId;
      styleTag.textContent = `
            #chat-helper-skip-notice {
                padding: 4px 8px;
                font-size: 12px;
                line-height: 1.4;
                white-space: pre-line;
                color: #fff;
                background: rgba(198, 40, 40, 0.9);
                box-sizing: border-box;
                width: 100%;
            }
            #chat-helper-buttons {
                position: relative;
                top: 0;
                /*margin-top: 36px;*/
                z-index: 1;
                background: rgba(144, 238, 144, 0.3);
                height: auto;
                width: 100%;
                overflow: visible;
                display: flex;
                gap: 3px;
                flex-wrap: wrap;
                padding: 4px;
                box-sizing: border-box;
            }

            #chat-helper-buttons button,
            #chat-helper-group-popover button {
                margin: 0;
                padding: 2px 6px;
                font-size: 12px;
                background-color: #0073e6;
                color: white;
                border: none;
                border-radius: 10px;
                cursor: pointer;
                height: auto;
                min-height: 20px;
                white-space: nowrap;
            }

            #chat-helper-buttons button:hover,
            #chat-helper-group-popover button:hover {
                opacity: 0.8;
            }

            #chat-helper-buttons button.draggable {
                cursor: pointer;
            }

            #chat-helper-buttons button.dragging,
            #chat-helper-group-popover button.dragging {
                opacity: 0.5;
                cursor: grabbing;
            }

            #chat-helper-buttons button.template-btn.global,
            #chat-helper-group-popover button.template-btn.global {
                background-color: #9c27b0;
            }

            #chat-helper-buttons button.template-btn.aliased,
            #chat-helper-group-popover button.template-btn.aliased {
                border: 2px solid #ff9800;
            }

            #chat-helper-buttons button.drop-before,
            #chat-helper-group-popover button.drop-before {
                box-shadow: -3px 0 0 #ff9800;
            }

            #chat-helper-buttons button.drop-after,
            #chat-helper-group-popover button.drop-after {
                box-shadow: 3px 0 0 #ff9800;
            }

            #chat-helper-buttons button.group-btn {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                background-color: #fff;
                color: #0073e6;
                border: 1.5px solid #0073e6;
            }

            #chat-helper-buttons button.group-btn.global {
                color: #9c27b0;
                border-color: #9c27b0;
            }

            #chat-helper-buttons button.group-btn::before {
                content: "▸";
                font-size: 10px;
            }

            #chat-helper-buttons button.group-btn[aria-expanded="true"]::before {
                content: "▾";
            }

            #chat-helper-buttons button.group-btn[aria-expanded="true"] {
                background-color: #0073e6;
                color: #fff;
            }

            #chat-helper-buttons button.group-btn.global[aria-expanded="true"] {
                background-color: #9c27b0;
            }

            #chat-helper-buttons .group-count {
                font-size: 10px;
                line-height: 1;
                padding: 2px 5px;
                border-radius: 8px;
                background: rgba(0, 0, 0, 0.12);
            }

            #chat-helper-group-popover {
                position: fixed;
                z-index: 10000;
                box-sizing: border-box;
                padding: 6px;
                overflow-y: auto;
                background: #fff;
                border: 1.5px solid #0073e6;
                border-radius: 6px;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            }

            #chat-helper-group-popover.global {
                border-color: #9c27b0;
            }

            #chat-helper-group-popover .group-popover-title {
                font-size: 11px;
                color: #555;
                margin: 0 2px 4px;
            }

            #chat-helper-group-popover .group-popover-list {
                display: flex;
                flex-wrap: wrap;
                gap: 3px;
            }

            .chat-helper-menu {
                position: fixed;
                z-index: 10001;
                min-width: 160px;
                background: #fff;
                color: #222;
                border: 1px solid #ccc;
                border-radius: 4px;
                box-shadow: 2px 2px 10px rgba(0, 0, 0, 0.3);
                font-size: 14px;
            }

            .chat-helper-menu .menu-item {
                padding: 8px 12px;
                cursor: pointer;
            }

            .chat-helper-menu .menu-item:hover {
                background: #f0f0f0;
            }

            #chat-helper-group-dialog {
                padding: 10px;
                width: 240px;
            }

            #chat-helper-group-dialog .group-dialog-title {
                font-weight: bold;
                margin-bottom: 8px;
            }

            #chat-helper-group-dialog .group-dialog-choices {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-bottom: 8px;
            }

            #chat-helper-group-dialog button {
                padding: 4px 10px;
                font-size: 12px;
                border: 1px solid #ccc;
                border-radius: 12px;
                background: #f5f5f5;
                color: #222;
                cursor: pointer;
            }

            #chat-helper-group-dialog input {
                width: 100%;
                box-sizing: border-box;
                padding: 6px;
                margin-bottom: 8px;
                font-size: 13px;
                border: 1px solid #ccc;
                border-radius: 3px;
            }

            #chat-helper-group-dialog .group-dialog-actions {
                display: flex;
                justify-content: flex-end;
                gap: 6px;
            }

            #chat-helper-group-dialog button.primary {
                background: #0073e6;
                border-color: #0073e6;
                color: #fff;
            }

            #chat-helper-buttons button.save-btn {
                background-color: #4caf50;
                cursor: pointer;
            }

            #input-panel #container {
                position: relative;
            }

            #input-panel #top {
                position: relative;
                z-index: 200;
            }

            #chat-helper-buttons img,
            #chat-helper-group-popover img {
                --img-size: 15px;
                height: var(--img-size);
                width: var(--img-size);
                vertical-align: middle;
            }
    `;

      iframe.contentDocument.head.appendChild(styleTag);
    }

    this.applyDynamicIframeStyles(iframe);
  },

  addMainPageStyles() {
    const styleId = "chat-helper-main-styles";
    if (document.querySelector(`#${styleId}`)) return;

    const styleTag = document.createElement("style");
    styleTag.id = styleId;
    styleTag.textContent = `
            #chat-helper-context-menu {
                position: absolute;
                background: white;
                border: 1px solid #ccc;
                box-shadow: 2px 2px 10px rgba(0, 0, 0, 0.2);
                border-radius: 4px;
                z-index: 10000;
                min-width: 140px;
            }

            #chat-helper-context-menu .menu-item {
                padding: 8px 12px;
                cursor: pointer;
                font-size: 14px;
            }

            #chat-helper-context-menu .menu-item:hover {
                background: #f0f0f0;
            }

            #chat-helper-management-modal {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.5);
                z-index: 10001;
                display: flex;
                justify-content: center;
                align-items: center;
            }

            #chat-helper-management-modal .modal-content {
                background: white;
                border-radius: 8px;
                width: 80%;
                max-width: 800px;
                max-height: 80%;
                overflow: hidden;
                display: flex;
                flex-direction: column;
            }

            #chat-helper-management-modal .modal-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 16px;
                border-bottom: 1px solid #ddd;
            }

            #chat-helper-management-modal .modal-header h2 {
                margin: 0;
                font-size: 20px;
            }

            #chat-helper-management-modal .close-btn {
                background: none;
                border: none;
                font-size: 24px;
                cursor: pointer;
                padding: 0 8px;
            }

            #chat-helper-management-modal .modal-body {
                padding: 16px;
                overflow-y: auto;
                flex: 1;
            }

            #chat-helper-management-modal .tabs {
                display: flex;
                gap: 8px;
                margin-bottom: 16px;
                flex-wrap: wrap;
            }

            #chat-helper-management-modal .tab {
                padding: 8px 16px;
                border: 1px solid #ddd;
                background: #f5f5f5;
                cursor: pointer;
                border-radius: 4px;
            }

            #chat-helper-management-modal .tab.active {
                background: #0073e6;
                color: white;
                border-color: #0073e6;
            }

            #chat-helper-management-modal .tab-content {
                min-height: 200px;
            }

            #chat-helper-management-modal .tab-content.hidden {
                display: none;
            }

            #chat-helper-management-modal .settings-section {
                margin-bottom: 20px;
            }

            #chat-helper-management-modal .settings-section h3 {
                margin: 0 0 12px 0;
                color: #333;
            }

            #chat-helper-management-modal .setting-item {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 8px;
                cursor: pointer;
            }

            #chat-helper-management-modal .setting-item input[type="checkbox"] {
                width: 18px;
                height: 18px;
            }

            #chat-helper-management-modal .setting-desc {
                margin: 0 0 16px 26px;
                color: #666;
                font-size: 12px;
            }

            #chat-helper-management-modal .template-list {
                list-style: none;
                padding: 0;
                margin: 0;
            }

            #chat-helper-management-modal .template-item {
                display: flex;
                align-items: center;
                padding: 8px;
                border: 1px solid #ddd;
                margin-bottom: 4px;
                border-radius: 4px;
                background: white;
            }

            #chat-helper-management-modal .template-item.dragging {
                opacity: 0.5;
            }

            #chat-helper-management-modal .drag-handle {
                cursor: move;
                margin-right: 8px;
                color: #888;
            }

            #chat-helper-management-modal .template-caption {
                flex: 1;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            #chat-helper-management-modal .template-item.has-alias {
                background-color: #fff9f0;
                border-color: #ff9800;
            }

            #chat-helper-management-modal .alias-indicator {
                font-weight: bold;
                color: #ff9800;
                margin-right: 6px;
            }

            #chat-helper-management-modal .original-caption {
                color: #888;
                font-size: 12px;
                font-style: italic;
                margin-left: 4px;
            }

            #chat-helper-management-modal .template-time {
                color: #888;
                font-size: 12px;
                margin-right: 8px;
            }

            #chat-helper-management-modal .delete-template-btn {
                background: #f44336;
                color: white;
                border: none;
                padding: 4px 8px;
                border-radius: 4px;
                cursor: pointer;
            }

            #chat-helper-management-modal .channel-section {
                margin-bottom: 24px;
            }

            #chat-helper-management-modal .channel-section h3 {
                margin: 0 0 8px 0;
                color: #333;
            }
    `;

    document.head.appendChild(styleTag);
  }
};

// スタンプ自動読み込み
const StampLoader = {
  loaded: false,

  autoLoadStamps(iframe) {
    if (this.loaded) return;
    if (!Settings.get().autoLoadStamps) return;


    setTimeout(() => {
      setTimeout(() => {
        this.loaded = true;

        // CCPPP初期化（スタンプ読み込み後）
        setTimeout(() => {
          CCPPP.init(iframe);
        }, 500);
      }, 100);
    }, 1000);
  }
};

// メイン処理
const ChatHelper = {
  initialized: false,
  observer: null,

  init() {
    console.log("YouTube Chat Helper v2.7 を初期化中...");

    this.listenForDataChanges();

    // iframe内で実行されているかチェック
    const isInIframe = window.self !== window.top;
    const isYouTubeChatIframe = window.location.href.includes("youtube.com/live_chat");

    if (isInIframe && isYouTubeChatIframe) {
      // iframe内のYouTubeチャット - 直接初期化
      console.log("YouTube Chat Helper: iframe内のチャットを検出、直接初期化");
      this.initializeCurrentFrame();
      return;
    }

    // 通常のページ（YouTube/Holodex）
    console.log("YouTube Chat Helper: 通常のページとして初期化");
    UI.addMainPageStyles();
    this.observeDOM();
    this.checkForChatFrame();

    // 設定変更を監視
    Settings.listenForChanges((newSettings) => {
      console.log("設定が変更されました:", newSettings);
      CCPPP.enabled = newSettings.ccpppEnabled;
      if (UI.currentIframe) {
        UI.applyDynamicIframeStyles(UI.currentIframe);
      }

      // CCPPPが有効になった場合、再初期化
      if (newSettings.ccpppEnabled && UI.currentIframe) {
        CCPPP.init(UI.currentIframe);
      }
    });
  },

  // テンプレートが外から書き換えられたら（書き出し・読み込みページ、別タブ）ボタン列を作り直す。
  // 同じ文書での書き込みは content.js の chatHelperDataChanged、別の文書（チャット iframe・別タブ）は storage イベントで届く
  listenForDataChanges() {
    const rerender = () => {
      if (UI.currentIframe?.contentDocument) UI.setupChatButtons(UI.currentIframe);
    };
    window.addEventListener("chatHelperDataChanged", rerender);
    window.addEventListener("storage", (e) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      // チャット iframe 自身のボタン操作で保存した直後は、もう同じ内容で描かれている。
      // 作り直すと開き直したグループのポップオーバーが閉じるので飛ばす
      const doc = UI.currentIframe?.contentDocument;
      if (doc && doc.__chatHelperRenderedData === e.newValue) return;
      rerender();
    });
  },

  initializeCurrentFrame() {
    // 現在のウィンドウがiframe内のチャットの場合、自分自身を初期化
    console.log("initializeCurrentFrame: 現在のフレームを初期化");

    // iframe要素の代わりに、windowオブジェクトを使用
    const pseudoIframe = {
      contentDocument: document,
      contentWindow: window
    };

    try {
      UI.addStyles(pseudoIframe);
      UI.setupChatButtons(pseudoIframe);
      StampLoader.autoLoadStamps(pseudoIframe);

      // 設定変更を監視
      Settings.listenForChanges((newSettings) => {
        console.log("iframe内: 設定が変更されました:", newSettings);
        CCPPP.enabled = newSettings.ccpppEnabled;
        UI.applyDynamicIframeStyles(pseudoIframe);

        if (newSettings.ccpppEnabled) {
          CCPPP.init(pseudoIframe);
        }
      });

      console.log("initializeCurrentFrame: 初期化完了");
    } catch (e) {
      console.error("initializeCurrentFrame: エラー", e);
    }
  },

  observeDOM() {
    if (this.observer) this.observer.disconnect();

    this.observer = new MutationObserver(
      Utils.debounce(() => {
        this.checkForChatFrame();
      }, 500)
    );

    this.observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    let lastUrl = location.href;
    const urlObserver = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        this.initialized = false;
        StampLoader.loaded = false;
        this.checkForChatFrame();
      }
    });

    urlObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  },

  checkForChatFrame() {
    const isHolodex = Utils.isHolodex();
    const isYouTube = Utils.isYouTube();

    if (isHolodex) {
      // Holodexの場合、複数のチャットiframeを処理
      this.checkForChatFrameHolodex();
    } else if (isYouTube) {
      // YouTubeの場合、単一のチャットiframeを処理
      this.checkForChatFrameYouTube();
    }
  },

  checkForChatFrameYouTube() {
    // YouTube用
    const chatFrame = document.querySelector("iframe#chatframe");
    if (!chatFrame) return;

    // 既に初期化済みかチェック
    let hasButtons = false;
    try {
      if (chatFrame.contentDocument) {
        hasButtons = chatFrame.contentDocument.querySelector("#chat-helper-buttons") !== null;
      }
    } catch (e) {
      // クロスオリジンの場合は確認できない
    }

    if (this.initialized && hasButtons) {
      return; // 既に初期化済みでボタンも存在
    }

    if (!chatFrame.dataset.chatHelperListenerAdded) {
      chatFrame.addEventListener("load", () => {
        this.initialized = false; // リロード時にフラグをクリア
        this.initializeFrame(chatFrame);
      });
      chatFrame.dataset.chatHelperListenerAdded = "true";
    }

    try {
      if (chatFrame.contentDocument?.readyState === "complete") {
        this.initializeFrame(chatFrame);
      }
    } catch (e) {
      // クロスオリジンの場合、loadイベントを待つ
      console.log("チャットフレームのloadイベントを待機中...");
    }
  },

  checkForChatFrameHolodex() {
    // Holodex用：複数のチャットiframeを検出
    // 注意: Holodex親ページからはクロスオリジン制約によりiframe内にアクセスできません
    // iframe内での自己初期化（initializeCurrentFrame）に依存します
    const chatFrames = [];

    // Holodex専用のセレクタで検索
    const holodexSelectors = [
      "div.embedded-chat iframe",
      "div.watch-live-chat iframe",
      "div.cell-content iframe"
    ];

    for (const selector of holodexSelectors) {
      const iframes = document.querySelectorAll(selector);
      iframes.forEach(iframe => {
        try {
          if (iframe.src && iframe.src.includes("youtube.com/live_chat")) {
            // 重複を避ける
            if (!chatFrames.includes(iframe)) {
              chatFrames.push(iframe);
            }
          }
        } catch (e) {
          // エラーを無視（クロスオリジンの場合）
          console.warn("iframe.src にアクセスできません（クロスオリジン）:", e);
        }
      });
    }

    // フォールバック：すべてのiframeをチェック
    if (chatFrames.length === 0) {
      const allIframes = document.querySelectorAll("iframe");
      for (const iframe of allIframes) {
        try {
          if (iframe.src && iframe.src.includes("youtube.com/live_chat")) {
            chatFrames.push(iframe);
          }
        } catch (e) {
          console.warn("iframe.src にアクセスできません（クロスオリジン）:", e);
        }
      }
    }

    if (chatFrames.length === 0) {
      console.log("Holodex: チャットフレームが見つかりません");
      return;
    }

    console.log(`Holodex: ${chatFrames.length} 個のチャットフレームを検出`);
    console.log("Holodex: iframe内で自己初期化が実行されます（クロスオリジン制約のため親ページからは初期化不可）");

    // クロスオリジンの場合、親ページからiframe内を初期化することはできません
    // 代わりに、all_frames:trueにより、iframe内でスクリプトが実行され、
    // initializeCurrentFrame()によって自己初期化されます
  },

  initializeFrameSafe(iframe, frameId) {
    console.log(`initializeFrameSafe: ${frameId} の初期化開始`);

    // フレームを初期化（戻り値で成功/失敗を判定）
    const success = this.initializeFrame(iframe);

    if (success) {
      // 初期化成功時のみマークを付ける
      iframe.dataset.chatHelperInitialized = "true";
      console.log(`initializeFrameSafe: ${frameId} の初期化成功、マークを設定`);
    } else {
      console.warn(`initializeFrameSafe: ${frameId} の初期化失敗`);
    }
  },

  initializeFrame(iframe) {
    console.log("initializeFrame: チャットフレームを初期化中...");

    // iframe.contentDocument が null の場合は初期化をスキップ
    if (!iframe.contentDocument) {
      console.warn("initializeFrame: iframe.contentDocument is null, cannot initialize frame");
      this.initialized = false;
      return false; // 失敗を返す
    }

    console.log("initializeFrame: iframe.contentDocument が有効です");

    try {
      this.initialized = true;

      console.log("initializeFrame: UI.addStyles を呼び出し");
      UI.addStyles(iframe);

      console.log("initializeFrame: UI.setupChatButtons を呼び出し");
      UI.setupChatButtons(iframe);

      console.log("initializeFrame: StampLoader.autoLoadStamps を呼び出し");
      StampLoader.autoLoadStamps(iframe);

      console.log("initializeFrame: YouTube Chat Helper の初期化完了！");
      return true; // 成功を返す
    } catch (e) {
      console.error("initializeFrame: 初期化中にエラーが発生:", e);
      this.initialized = false;
      return false; // 失敗を返す
    }
  }
};

// 初期化（Node から読み込んだときはテスト用に公開するだけ。ESM の export はクラシックスクリプトを壊すので使わない）
if (typeof window === "undefined") {
  module.exports = { EmojiResolver, Utils, Storage, UI };
} else if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => ChatHelper.init());
} else {
  ChatHelper.init();
}
