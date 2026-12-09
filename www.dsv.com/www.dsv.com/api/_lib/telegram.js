/**
 * Notify admin when a visitor starts a support chat.
 *
 * Prefers Vercel/process env (scoped per host):
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
 * Falls back to Supabase Edge Function chat-telegram-notify
 *   (secrets TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID on that project only).
 */
async function sendTelegramDirect(info) {
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!botToken || !chatId) return { ok: false, skipped: true };

  const name = String((info && info.name) || "Visitor");
  const ip = String((info && info.ip) || "—");
  const city = String((info && info.city) || "—");
  const country = String((info && info.country) || "").trim();
  const message = String((info && info.message) || "").trim();

  const lines = [
    "💬 Someone used the chat widget",
    "",
    "Name: " + name,
    "IP: " + ip,
    "City: " + city
  ];
  if (country) lines.push("Country: " + country);
  if (message) {
    lines.push("");
    lines.push("First message:");
    lines.push(message.slice(0, 500));
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
  try {
    const res = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n").slice(0, 3500),
        disable_web_page_preview: true
      }),
      signal: controller ? controller.signal : undefined
    });
    const data = await res.json().catch(function () { return null; });
    if (!res.ok || !(data && data.ok)) {
      return {
        ok: false,
        error: (data && data.description) || ("Telegram HTTP " + res.status)
      };
    }
    return { ok: true, via: "direct" };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Telegram send failed" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function sendTelegramViaEdge(info) {
  info = info || {};
  const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!base || !key) return { ok: false, skipped: true };

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;

  try {
    const res = await fetch(base + "/functions/v1/chat-telegram-notify", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        apikey: key,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({
        name: info.name || "Visitor",
        ip: info.ip || "",
        city: info.city || "",
        country: info.country || "",
        message: info.message || ""
      }),
      signal: controller ? controller.signal : undefined
    });
    const data = await res.json().catch(function () { return null; });
    if (!res.ok || !(data && data.ok)) {
      return { ok: false, error: (data && data.error) || ("HTTP " + res.status) };
    }
    return { ok: true, via: "edge" };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Edge notify failed" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function notifyChatWidgetStarted(info) {
  info = info || {};
  const direct = await sendTelegramDirect(info);
  if (direct.ok || !direct.skipped) return direct;
  return sendTelegramViaEdge(info);
}

function notifyChatWidgetStartedAsync(info) {
  // Fire-and-forget — never block the chat API on Telegram.
  return notifyChatWidgetStarted(info).catch(function () {
    return { ok: false };
  });
}

module.exports = {
  notifyChatWidgetStarted: notifyChatWidgetStartedAsync,
  notifyChatWidgetStartedSync: notifyChatWidgetStarted
};
