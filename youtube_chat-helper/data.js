// 書き出し・読み込みページ。テンプレートは YouTube の localStorage にあるので、
// 開いている YouTube タブの content.js（最上位フレーム）に読み書きを頼む
const SETTINGS_KEY = "chatHelperSettings";
const T = ChatHelperTransfer;

const $ = (id) => document.getElementById(id);

function showMessage(id, text, kind) {
  const el = $(id);
  el.textContent = text;
  el.className = `message ${kind}`;
  el.hidden = false;
}

function clearMessage(id) {
  $(id).hidden = true;
}

// 応答する YouTube タブを探して、そこへメッセージを送る
async function sendToYouTube(message) {
  const tabs = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
  if (tabs.length === 0) {
    throw new Error("YouTube のタブが開いていません。YouTube を開いてから、もう一度押してください。");
  }
  for (const tab of tabs) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
      if (res) return res;
    } catch {
      // 拡張機能を入れる前・更新する前から開いていたタブは応答しない。次のタブを試す
    }
  }
  throw new Error("YouTube のタブが応答しません。YouTube のタブを再読み込みしてから、もう一度押してください。");
}

async function readTemplates() {
  const res = await sendToYouTube({ type: "chatHelper:getTemplates" });
  if (!res.ok) throw new Error(`テンプレートを読めませんでした: ${res.error}`);
  return T.parseStored(res.raw);
}

async function writeTemplates(chatData) {
  const res = await sendToYouTube({ type: "chatHelper:setTemplates", chatData });
  if (!res.ok) throw new Error(`テンプレートを保存できませんでした: ${res.error}`);
}

async function readSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return result[SETTINGS_KEY] ?? null;
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateStamp(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function describe(summary) {
  return `グローバル ${summary.global} 件、チャンネル別 ${summary.channelTemplates} 件（${summary.channels} チャンネル）`;
}

async function onExport() {
  clearMessage("export-message");
  $("export-btn").disabled = true;
  try {
    const now = new Date();
    const chatData = await readTemplates();
    const settings = await readSettings();
    const payload = T.buildExport({ chatData, settings, now });
    download(`youtube-chat-helper-${dateStamp(now)}.json`, JSON.stringify(payload, null, 2));
    showMessage("export-message", `書き出しました: ${describe(T.summarize(chatData))}${settings ? "、設定" : ""}`, "ok");
  } catch (e) {
    showMessage("export-message", e.message, "error");
  } finally {
    $("export-btn").disabled = false;
  }
}

let pendingImport = null;

function resetImport() {
  pendingImport = null;
  $("import-file").value = "";
  $("import-preview").hidden = true;
}

async function onFileChosen() {
  clearMessage("import-message");
  $("import-preview").hidden = true;
  const file = $("import-file").files[0];
  if (!file) return;
  try {
    pendingImport = T.parseImport(await file.text());
  } catch (e) {
    pendingImport = null;
    showMessage("import-message", e.message, "error");
    return;
  }
  $("import-summary").textContent = `${file.name}: ${describe(T.summarize(pendingImport.chatData))}${pendingImport.settings ? "、設定あり" : "、設定なし"}`;
  const hasSettings = Boolean(pendingImport.settings);
  $("import-settings").disabled = !hasSettings;
  $("import-settings").checked = hasSettings;
  $("settings-note").textContent = hasSettings
    ? "設定はファイルの内容で上書きします。"
    : "このファイルに設定は入っていません。";
  $("import-preview").hidden = false;
}

async function onImport() {
  if (!pendingImport) return;
  clearMessage("import-message");
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const withSettings = $("import-settings").checked && Boolean(pendingImport.settings);
  $("import-btn").disabled = true;
  try {
    const current = await readTemplates();
    let next, result;
    if (mode === "replace") {
      const ok = confirm(
        `いまのテンプレート（${describe(T.summarize(current))}）をすべて消して、ファイルの内容に置き換えます。元に戻せません。続けますか？`
      );
      if (!ok) return;
      next = pendingImport.chatData;
      result = `置き換えました: ${describe(T.summarize(next))}`;
    } else {
      const merged = T.mergeChatData(current, pendingImport.chatData);
      next = merged.data;
      result = `${merged.added} 件を追加しました（同じ内容の ${merged.skipped} 件は飛ばしました）`;
    }
    await writeTemplates(next);
    if (withSettings) {
      const currentSettings = (await readSettings()) ?? {};
      await chrome.storage.local.set({ [SETTINGS_KEY]: { ...currentSettings, ...pendingImport.settings } });
      result += "。設定も読み込みました";
    }
    showMessage("import-message", `${result}。開いているチャットのボタンにも反映されます。`, "ok");
    resetImport();
  } catch (e) {
    showMessage("import-message", e.message, "error");
  } finally {
    $("import-btn").disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("export-btn").addEventListener("click", onExport);
  $("import-file").addEventListener("change", onFileChosen);
  $("import-btn").addEventListener("click", onImport);
  $("import-cancel").addEventListener("click", () => {
    clearMessage("import-message");
    resetImport();
  });
});
