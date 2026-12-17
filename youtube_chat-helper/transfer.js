// テンプレートと設定の書き出し・読み込み（純粋な処理だけ。chrome.* や DOM は data.js 側）
const ChatHelperTransfer = (() => {
  const APP = "youtube-chat-helper";
  const FORMAT_VERSION = 1;

  const emptyData = () => ({ channels: [], global: [] });

  // localStorage["chatData"] の生文字列を読む。無い・壊れているときは空
  function parseStored(raw) {
    if (!raw) return emptyData();
    try {
      const data = JSON.parse(raw);
      return {
        channels: Array.isArray(data?.channels) ? data.channels : [],
        global: Array.isArray(data?.global) ? data.global : []
      };
    } catch {
      return emptyData();
    }
  }

  function buildExport({ chatData, settings, now }) {
    return {
      app: APP,
      formatVersion: FORMAT_VERSION,
      exportedAt: now.toISOString(),
      chatData,
      settings: settings ?? null
    };
  }

  function validateTemplates(list, where) {
    if (!Array.isArray(list)) throw new Error(`${where} のテンプレート一覧が配列ではありません。`);
    list.forEach((t, i) => {
      if (!t || !Array.isArray(t.content)) {
        throw new Error(`${where} の ${i + 1} 件目のテンプレートに中身（content）がありません。`);
      }
    });
  }

  function validateChatData(data) {
    validateTemplates(data.global ?? [], "グローバル");
    if (!Array.isArray(data.channels ?? [])) throw new Error("チャンネル一覧が配列ではありません。");
    (data.channels ?? []).forEach((c, i) => {
      if (!c || typeof c.name !== "string" || !c.name) {
        throw new Error(`${i + 1} 番目のチャンネルにチャンネル名がありません。`);
      }
      validateTemplates(c.data ?? [], `チャンネル「${c.name}」`);
    });
    return {
      channels: (data.channels ?? []).map(c => ({ name: c.name, href: c.href ?? "", data: c.data ?? [] })),
      global: data.global ?? []
    };
  }

  // 設定は値が文字列・数値・真偽値のものだけ受け取る
  function pickSettings(settings) {
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
    const picked = {};
    for (const [key, value] of Object.entries(settings)) {
      if (["string", "number", "boolean"].includes(typeof value)) picked[key] = value;
    }
    return picked;
  }

  // 書き出したファイル、または localStorage の chatData をそのまま保存したものを読む
  function parseImport(text) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("JSON として読めません。書き出したファイルを選んでください。");
    }
    if (json?.app === APP) {
      if (json.formatVersion > FORMAT_VERSION) {
        throw new Error("このファイルは新しい版の拡張機能で書き出されています。拡張機能を更新してから読み込んでください。");
      }
      if (!json.chatData || typeof json.chatData !== "object") throw new Error("このファイルの形式ではテンプレートが見つかりません。");
      return { chatData: validateChatData(json.chatData), settings: pickSettings(json.settings) };
    }
    if (json && typeof json === "object" && (Array.isArray(json.global) || Array.isArray(json.channels))) {
      return { chatData: validateChatData(json), settings: null };
    }
    throw new Error("このファイルの形式は読み込めません。この拡張機能で書き出したファイルを選んでください。");
  }

  // 同じ内容かどうかは並び（文字列とスタンプ）で判定する。表示名・別名・グループは見ない
  function templateKey(t) {
    return JSON.stringify((t.content || []).map(p =>
      typeof p === "string" ? p : (p?.emojiId || p?.alt || p?.src || "")
    ));
  }

  function appendNew(existing, incoming) {
    const seen = new Set(existing.map(templateKey));
    const result = [...existing];
    let added = 0, skipped = 0;
    for (const t of incoming) {
      const key = templateKey(t);
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
      result.push({ ...t });
      added++;
    }
    return { list: result, added, skipped };
  }

  // 追加読み込み: 既存は残し、同じ内容でないものだけ後ろに足す
  function mergeChatData(current, incoming) {
    let added = 0, skipped = 0;
    const g = appendNew(current.global, incoming.global);
    added += g.added; skipped += g.skipped;

    const channels = current.channels.map(c => ({ ...c, data: [...c.data] }));
    for (const inc of incoming.channels) {
      const idx = channels.findIndex(c => c.name === inc.name);
      const base = idx >= 0 ? channels[idx] : { name: inc.name, href: inc.href ?? "", data: [] };
      const r = appendNew(base.data, inc.data);
      added += r.added; skipped += r.skipped;
      const merged = { ...base, href: base.href || inc.href || "", data: r.list };
      if (idx >= 0) channels[idx] = merged; else channels.push(merged);
    }
    return { data: { channels, global: g.list }, added, skipped };
  }

  function summarize(data) {
    const channelTemplates = data.channels.reduce((n, c) => n + (c.data?.length ?? 0), 0);
    return { global: data.global.length, channels: data.channels.length, channelTemplates, total: data.global.length + channelTemplates };
  }

  return { APP, FORMAT_VERSION, parseStored, buildExport, parseImport, mergeChatData, summarize };
})();

if (typeof module !== "undefined") module.exports = ChatHelperTransfer;
