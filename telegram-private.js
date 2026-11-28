// StreamPlayer Telegram browser entry — built into telegram-private.bundle.js by GitHub Actions.
import { TelegramClient, Api } from "teleproto";
import { StringSession } from "teleproto/sessions";

const SESSION_KEY = "streamplayer-telegram-session-v1";
let client = null;
let credentials = null;
let pendingPhone = "";
let pendingHash = "";

const clean = value => String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const episodePatterns = [
  /(?:s|season)\s*(\d{1,2})[ ._-]*e(?:p(?:isode)?)?\s*(\d{1,3})/i,
  /עונה\s*(\d{1,2})\s*פרק\s*(\d{1,3})/i,
  /(?:פרק|episode|ep\.?|פרקון)\s*#?\s*(\d{1,3})/i,
  /(?:^|[ ._\-\[(])#?(\d{1,3})(?=[ ._\-\])]|$)/i
];
function episodeFrom(text, hasMedia = false) {
  const value = String(text || "").replace(/\.(?:mkv|mp4|m4v|avi|mov|webm)$/i, "");
  for (let i = 0; i < episodePatterns.length; i++) {
    if (i === 3 && !hasMedia) continue;
    const m = value.match(episodePatterns[i]);
    if (!m) continue;
    const season = i < 2 ? Number(m[1] || 1) : 1;
    const episode = i < 2 ? Number(m[2]) : Number(m[1]);
    if (episode > 0 && episode <= 999) return { season, episode };
  }
  // Filenames such as "Anime.Name.012.1080p" are common; only infer from media posts.
  if (hasMedia) {
    const m = value.match(/(?:^|[._ -])(?:ep|episode)?[._ -]?(\d{1,3})(?:[._ -](?:480|720|1080|1440|2160)p)?(?:$|[._ -])/i);
    if (m && Number(m[1]) > 0) return { season: 1, episode: Number(m[1]) };
  }
  return null;
}
function mediaFileName(media) {
  const attrs = media?.document?.attributes || media?.webpage?.document?.attributes || [];
  const attr = attrs.find(x => /Filename/i.test(String(x.className || x._ || "")));
  return attr?.fileName || attr?.filename || "";
}
function parseChannelLink(value) {
  const raw = String(value || "").trim();
  try {
    const url = new URL(raw.startsWith("@") ? "https://t.me/" + raw.slice(1) : raw);
    if (!["t.me", "www.t.me"].includes(url.hostname)) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "s") parts.shift();
    if (!parts.length) return null;
    if (parts[0] === "joinchat" && parts[1]) return { kind: "invite", hash: parts[1] };
    if (parts[0].startsWith("+")) return { kind: "invite", hash: parts[0].slice(1) };
    return { kind: "public", username: parts[0].replace(/[^a-zA-Z0-9_]/g, "") };
  } catch { return null; }
}
async function resolveChannel(link, allowJoin = false) {
  const parsed = parseChannelLink(link);
  if (!parsed) throw new Error("קישור Telegram לא תקין.");
  if (parsed.kind === "public") return client.getEntity(parsed.username);
  const invite = await client.invoke(new Api.messages.CheckChatInvite({ hash: parsed.hash }));
  const kind = String(invite.className || invite._ || "");
  if (/ChatInviteAlready/i.test(kind) && invite.chat) return invite.chat;
  if (!allowJoin) throw new Error("הערוץ הפרטי המקושר אינו נגיש לחשבון. יש להצטרף אליו ב-Telegram לפני הסריקה.");
  // The user explicitly supplied this root invite link, so joining this root channel is intentional.
  try {
    const joined = await client.invoke(new Api.messages.ImportChatInvite({ hash: parsed.hash }));
    const chat = joined.chats?.[0];
    if (chat) return chat;
  } catch (error) {
    const message = String(error.errorMessage || error.message || "");
    if (!/USER_ALREADY_PARTICIPANT/i.test(message)) {
      throw new Error(/INVITE_REQUEST_SENT/i.test(message)
        ? "בקשת ההצטרפות נשלחה וממתינה לאישור מנהלי הערוץ."
        : "לא ניתן להצטרף לערוץ הראשי דרך הקישור הזה: " + (message || "שגיאת Telegram"));
    }
  }
  const refreshed = await client.invoke(new Api.messages.CheckChatInvite({ hash: parsed.hash }));
  if (refreshed.chat) return refreshed.chat;
  throw new Error("Telegram לא אישר הצטרפות לערוץ הראשי.");
}
function messageUrl(entity, message) {
  const username = entity.username;
  return username ? "https://t.me/" + username + "/" + message.id : "https://t.me/c/" + String(entity.id).replace(/^-100/, "") + "/" + message.id;
}
async function readChannel(link, limit, allowJoin = false, knownEntity = null) {
  const entity = knownEntity || await resolveChannel(link, allowJoin);
  const messages = await client.getMessages(entity, { limit });
  const title = clean(entity.title || entity.username || "ערוץ Telegram"), username = entity.username || "";
  const normalized = messages.filter(m => m && Number(m.id) > 0).map(m => {
    const doc = m.media?.document || m.media?.webpage?.document;
    const attrs = doc?.attributes || [];
    const attr = attrs.find(x => x?.fileName || x?.filename || /Filename/i.test(String(x?.className || x?._ || "")));
    const fileName = attr?.fileName || attr?.filename || "";
    const caption = clean(m.message || m.text || ""), text = [caption, fileName].filter(Boolean).join(" ");
    const links = (m.entities || []).filter(e => e?.url).map(e => e.url);
    return { id: Number(m.id), text, caption, fileName, links, url: messageUrl(entity, m), hasMedia: Boolean(m.media), mediaType: m.media?.className || m.media?._ || "" };
  });
  const episodes = [], unresolved = [];
  for (const m of normalized) {
    const ep = episodeFrom(m.text, m.hasMedia);
    const item = { title: (m.caption || m.fileName || m.text).slice(0, 180), fileName: m.fileName, messageUrl: m.url, hasMedia: m.hasMedia, mediaType: m.mediaType, mediaLinks: [] };
    if (ep) episodes.push({ ...ep, ...item });
    else if (m.hasMedia || m.caption || m.links.length) unresolved.push(item);
  }
  return { title, username, messages: normalized, episodes, unresolved };
}
async function scan(channel, limit) {
  if (!client || !(await client.checkAuthorization())) throw new Error("צריך להתחבר קודם לחשבון Telegram.");
  const maxChannels = 300, maxDepth = 4;
  const rootEntity = await resolveChannel(channel, true);
  const root = await readChannel(channel, limit, false, rootEntity);
  const visited = new Set([String(rootEntity.id || rootEntity.username || rootEntity.title).toLowerCase()]);
  const allChannels = [root], queue = [{ entity: rootEntity, data: root, depth: 0 }], errors = [];
  const keyOf = e => String(e.id || e.username || e.title || "").toLowerCase();
  const pattern = /(?:https?:\/\/)?(?:www\.)?t\.me\/(?:s\/)?(?:[A-Za-z0-9_]{5,}(?:\/\d+)?|\+[A-Za-z0-9_-]{8,}|joinchat\/[A-Za-z0-9_-]{8,})/gi;
  const linksIn = messages => {
    const links = new Set();
    for (const m of messages || []) {
      let match;
      while ((match = pattern.exec(m.text || "")) !== null) links.add(match[0]);
      for (const raw of m.links || []) {
        const hit = String(raw || "").match(/(?:https?:\/\/)?(?:www\.)?t\.me\/(?:s\/)?(?:[A-Za-z0-9_]{5,}(?:\/\d+)?|\+[A-Za-z0-9_-]{8,}|joinchat\/[A-Za-z0-9_-]{8,})/i);
        if (hit) links.add(hit[0]);
      }
    }
    return [...links];
  };
  let discoveredLinks = 0;
  while (queue.length && allChannels.length < maxChannels) {
    const current = queue.shift();
    if (current.depth >= maxDepth) continue;
    for (const raw of linksIn(current.data.messages)) {
      const link = /^https?:\/\//i.test(raw) ? raw : "https://" + raw.replace(/^www\./i, "");
      try {
        const entity = await resolveChannel(link, false), key = keyOf(entity);
        if (visited.has(key)) continue;
        visited.add(key); discoveredLinks++;
        const data = await readChannel(link, limit, false, entity);
        data.depth = current.depth + 1;
        allChannels.push(data); queue.push({ entity, data, depth: current.depth + 1 });
        if (allChannels.length >= maxChannels) break;
      } catch (error) { errors.push({ link, error: error.message || "לא ניתן לסרוק" }); }
    }
  }
  const totalMessages = allChannels.reduce((n, ch) => n + (ch.messages?.length || 0), 0);
  const mediaMessages = allChannels.reduce((n, ch) => n + (ch.messages || []).filter(m => m.hasMedia).length, 0);
  const totalEpisodes = allChannels.reduce((n, ch) => n + (ch.episodes?.length || 0), 0);
  return { ok: true, source: { title: root.title, username: root.username }, scannedAt: new Date().toISOString(),
    mainMessages: root.messages.length, linkedChannels: allChannels.length - 1, discoveredLinks, totalMessages,
    mediaMessages, totalEpisodes, unresolvedLinks: errors, maxDepth, maxChannels, channels: allChannels,
    notes: ["הסריקה עוברת בין ערוצים המקושרים בהודעות, עד עומק 4 ועד 300 ערוצים.",
      "ערוצים פרטיים נסרקים רק אם החשבון כבר חבר בהם; אין הצטרפות אוטומטית לערוצים מקושרים.",
      "זיהוי פרקים מבוסס על טקסט, כיתוב ושמות קובצי מדיה ש-Telegram חושף.",
      "זיהוי מדיה אינו הורדת קובצי וידאו."] };
}
window.StreamPlayerTelegram = {
  async sendCode({ apiId, apiHash, phone }) {
    const id = Number(apiId);
    if (!Number.isSafeInteger(id) || id <= 0 || !apiHash || !/^\+?[0-9]{7,15}$/.test(phone.replace(/[\s()-]/g, ""))) {
      throw new Error("בדוק את API ID, API Hash ומספר הטלפון.");
    }
    credentials = { apiId: id, apiHash };
    pendingPhone = phone.replace(/[\s()-]/g, "");
    client = new TelegramClient(new StringSession(""), id, apiHash, { connectionRetries: 5 });
    await client.connect();
    const result = await client.sendCode(credentials, pendingPhone);
    pendingHash = result.phoneCodeHash;
    return { isCodeViaApp: result.isCodeViaApp };
  },
  async verify({ code, password }) {
    if (!client || !credentials || !pendingHash) throw new Error("צריך לבקש קוד אימות קודם.");
    try {
      await client.invoke(new Api.auth.SignIn({ phoneNumber: pendingPhone, phoneCodeHash: pendingHash, phoneCode: String(code).trim() }));
    } catch (error) {
      const message = String(error.errorMessage || error.message || error.code || "שגיאה לא מזוהה");
      if (/SESSION_PASSWORD_NEEDED/i.test(message)) {
        if (!password) return { needsPassword: true };
        await client.signInWithPassword(credentials, { password: async () => password });
      } else {
        throw new Error(/PHONE_CODE_INVALID|PHONE_CODE_EXPIRED/i.test(message) ? "קוד האימות שגוי או שפג תוקפו." : message);
      }
    }
    if (!(await client.checkAuthorization())) throw new Error("Telegram לא אישר את ההתחברות.");
    localStorage.setItem(SESSION_KEY, client.session.save());
    pendingHash = "";
    return { ok: true };
  },
  async restore({ apiId, apiHash }) {
    if (client && await client.checkAuthorization()) return { connected: true };
    const saved = localStorage.getItem(SESSION_KEY);
    if (!saved) return { connected: false };
    const id = Number(apiId);
    if (!id || !apiHash) throw new Error("יש להזין שוב API ID ו-API Hash כדי לשחזר חיבור שמור.");
    credentials = { apiId: id, apiHash };
    client = new TelegramClient(new StringSession(saved), id, apiHash, { connectionRetries: 5 });
    await client.connect();
    const connected = await client.checkAuthorization();
    if (!connected) { localStorage.removeItem(SESSION_KEY); client = null; }
    return { connected };
  },
  async scan({ channel, limit }) { return scan(channel, limit); },
  async logout() {
    localStorage.removeItem(SESSION_KEY);
    const active = client;
    client = null; credentials = null; pendingHash = ""; pendingPhone = "";
    if (active) {
      try { await active.logOut(); } catch (error) { console.warn("Telegram logout:", error); }
      try { await active.disconnect(); } catch {}
    }
    return { ok: true };
  }
};

function wireLoginUi() {
  const state = document.getElementById("tgState");
  const value = id => document.getElementById(id)?.value?.trim() || "";
  document.getElementById("tgSendCode")?.addEventListener("click", async () => {
    const button = document.getElementById("tgSendCode");
    button.disabled = true;
    state.textContent = "מתחבר ל-Telegram ושולח קוד…";
    try {
      const result = await window.StreamPlayerTelegram.sendCode({ apiId: value("tgApiId"), apiHash: value("tgApiHash"), phone: value("tgPhone") });
      state.textContent = result.isCodeViaApp ? "נשלח קוד באפליקציית Telegram במכשיר אחר שמחובר לחשבון." : "קוד התחברות נשלח. בדוק את הודעות Telegram או SMS.";
    } catch (error) {
      state.textContent = error.message || "שליחת הקוד נכשלה.";
    } finally { button.disabled = false; }
  });
  document.getElementById("tgVerify")?.addEventListener("click", async () => {
    const button = document.getElementById("tgVerify");
    button.disabled = true;
    state.textContent = "מאמת את קוד ההתחברות…";
    try {
      const result = await window.StreamPlayerTelegram.verify({ code: value("tgCode"), password: value("tgPassword") });
      state.textContent = result.needsPassword ? "נדרשת סיסמת אימות דו-שלבי. הזן אותה ולחץ שוב על אימות." : "מחובר ל-Telegram. אפשר לסרוק ערוצים שהחשבון חבר בהם.";
    } catch (error) {
      state.textContent = error.message || "האימות נכשל.";
    } finally { button.disabled = false; }
  });
  document.getElementById("tgLogout")?.addEventListener("click", async () => {
    const button = document.getElementById("tgLogout");
    button.disabled = true;
    state.textContent = "מנתק את החשבון ומוחק את הסשן…";
    try {
      await window.StreamPlayerTelegram.logout();
      state.textContent = "התנתקת. הסשן המקומי נמחק מהדפדפן.";
    } catch (error) {
      state.textContent = "הסשן המקומי נמחק, אך Telegram לא אישר ניתוק מלא: " + (error.message || "שגיאה");
    } finally { button.disabled = false; }
  });
}
wireLoginUi();
