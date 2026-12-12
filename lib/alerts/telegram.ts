/**
 * The alerts bot: sending, and answering what people send it.
 *
 * It uses TELEGRAM_ALERTS_BOT_TOKEN, or the operator bot's token when that
 * is unset. Messages are plain text (no parse mode), so text from a
 * proposal can never become formatting or a link. The bot only talks in
 * private chats, never reads a cookie and cannot change anything on chain:
 * all it can touch is the alert profile linked to the chat that wrote.
 *
 * The request URL carries the token, so failures are reported as fixed
 * reasons, never as an error's own message.
 */

import "server-only"
import { createHash } from "node:crypto"
import { env } from "@/lib/env"
import {
  claimLinkCode,
  getKey,
  getProfileByChat,
  getTelegramByChat,
  isLinkCodeOpen,
  putKeyIfAbsent,
  saveProfileSettings,
  setTelegramPaused,
} from "@/lib/db/alerts"
import { readSettings, type AlertKind, type AlertSettings } from "./settings"

const API_TIMEOUT_MS = 5_000

export function alertsBotToken(): string | undefined {
  return env.TELEGRAM_ALERTS_BOT_TOKEN ?? env.TELEGRAM_BOT_TOKEN
}

type Button = { text: string; url: string } | { text: string; callback_data: string }
type Keyboard = Button[][]

type TelegramSendResult = "sent" | "blocked" | "failed" | "not_configured"

async function call(method: string, body: Record<string, unknown>): Promise<Response | null> {
  const token = alertsBotToken()
  if (!token) return null
  try {
    return await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
  } catch {
    return null
  }
}

/** Send plain text, optionally with buttons. Never throws. */
export async function sendAlertMessage(
  chatId: string,
  text: string,
  keyboard?: Keyboard,
): Promise<TelegramSendResult> {
  if (!alertsBotToken()) return "not_configured"
  const res = await call("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  })
  if (!res) return "failed"
  if (res.ok) return "sent"
  // 403: the person blocked the bot or deleted the chat.
  return res.status === 403 ? "blocked" : "failed"
}

/** The bot's @username for the t.me link, asked once and kept. */
export async function botUsername(): Promise<string | null> {
  const stored = await getKey<{ username: string }>("telegram.bot")
  if (stored) return stored.username
  const res = await call("getMe", {})
  if (!res?.ok) return null
  const data = (await res.json().catch(() => null)) as { result?: { username?: string } } | null
  const username = data?.result?.username
  if (!username || !/^[A-Za-z0-9_]{3,64}$/.test(username)) return null
  return (await putKeyIfAbsent("telegram.bot", { username })).username
}

/** An https button to the site, or none where the site URL is not https (local runs). */
export function openButton(path: string, text = "Open"): Keyboard | undefined {
  const base = env.NEXT_PUBLIC_APP_URL
  return base.startsWith("https://") ? [[{ text, url: `${base.replace(/\/$/, "")}${path}` }]] : undefined
}

export const hashLinkCode = (code: string): string =>
  createHash("sha256").update(`telegram-link:${code}`).digest("hex")

// ---- what people send the bot -----------------------------------------------------

/** The five switches `/settings` offers; the website has the full list. */
const BOT_SWITCHES: { kind: AlertKind; label: string }[] = [
  { kind: "status", label: "Status changes" },
  { kind: "deadline", label: "24-hour reminder" },
  { kind: "votes", label: "Votes" },
  { kind: "comments", label: "Comments" },
  { kind: "newReferendum", label: "New referenda" },
]

function settingsKeyboard(settings: AlertSettings): Keyboard {
  const rows: Keyboard = BOT_SWITCHES.map(({ kind, label }) => {
    const on = settings.rules[kind].on && settings.rules[kind].telegram
    return [{ text: `${on ? "On" : "Off"}: ${label}`, callback_data: `set:${kind}` }]
  })
  const open = openButton("/account/notifications", "Open full settings")
  return open ? [...rows, ...open] : rows
}

const SETTINGS_TEXT =
  "What this chat gets. Tap a line to switch it. Votes, comments and the reminder apply to referenda you follow."

const HELP_TEXT = [
  "This bot sends the alerts you chose on Enjin Governance.",
  "",
  "/settings  choose what this chat gets",
  "/status  see whether alerts are on",
  "/stop  pause alerts in this chat",
  "/start  switch them on again",
  "",
  "To remove the link, use Disconnect on the website: Account, Notifications.",
].join("\n")

const NOT_LINKED_TEXT =
  "This chat is not connected yet. On the website, open Account, Notifications and press Connect Telegram."

type TgUser = { first_name?: string; last_name?: string; username?: string }
type TgChat = { id: number; type: string }
export type TelegramUpdate = {
  update_id?: number
  message?: { text?: string; chat?: TgChat; from?: TgUser }
  callback_query?: {
    id: string
    data?: string
    from?: TgUser
    message?: { message_id: number; chat?: TgChat }
  }
}

const displayName = (u: TgUser | undefined): string =>
  [u?.first_name, u?.last_name].filter(Boolean).join(" ").slice(0, 80) || "Telegram user"

async function onMessage(chatId: string, text: string): Promise<void> {
  const [rawCommand = "", arg = ""] = text.trim().split(/\s+/, 2)
  // "/start@BotName" in a private chat is still /start.
  const command = rawCommand.split("@")[0]?.toLowerCase()
  const link = await getTelegramByChat(chatId)

  if (command === "/start" && arg) {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(arg) || !(await isLinkCodeOpen(hashLinkCode(arg)))) {
      await sendAlertMessage(
        chatId,
        "This link has expired or was already used. Create a new one on the website: Account, Notifications.",
      )
      return
    }
    await sendAlertMessage(
      chatId,
      "Link this chat to your alerts on Enjin Governance? The website will ask you to confirm.",
      [[{ text: "Link this chat", callback_data: `link:${arg}` }]],
    )
    return
  }
  if (command === "/start") {
    if (!link) return void (await sendAlertMessage(chatId, NOT_LINKED_TEXT))
    await setTelegramPaused(chatId, false)
    await sendAlertMessage(chatId, "Alerts are on in this chat. Send /settings to choose what you get.")
    return
  }
  if (command === "/stop") {
    if (!link) return void (await sendAlertMessage(chatId, NOT_LINKED_TEXT))
    await setTelegramPaused(chatId, true)
    await sendAlertMessage(
      chatId,
      "Paused. No alerts in this chat until you send /start. To remove the link, use Disconnect on the website.",
    )
    return
  }
  if (command === "/status") {
    await sendAlertMessage(
      chatId,
      !link
        ? NOT_LINKED_TEXT
        : link.paused
          ? "This chat is connected and paused. Send /start to get alerts again."
          : "This chat is connected and alerts are on.",
    )
    return
  }
  if (command === "/settings") {
    const profile = await getProfileByChat(chatId)
    if (!profile) return void (await sendAlertMessage(chatId, NOT_LINKED_TEXT))
    await sendAlertMessage(chatId, SETTINGS_TEXT, settingsKeyboard(readSettings(profile.settings)))
    return
  }
  if (command === "/help") return void (await sendAlertMessage(chatId, HELP_TEXT))
  await sendAlertMessage(chatId, "I do not know that. Send /help to see what I can do.")
}

async function onCallback(q: NonNullable<TelegramUpdate["callback_query"]>): Promise<void> {
  const chatId = q.message?.chat?.id != null ? String(q.message.chat.id) : null
  const answer = (text?: string) =>
    call("answerCallbackQuery", { callback_query_id: q.id, ...(text ? { text } : {}) })
  if (!chatId || q.message?.chat?.type !== "private" || !q.data) return void (await answer())

  if (q.data.startsWith("link:")) {
    const claimed = await claimLinkCode({
      codeHash: hashLinkCode(q.data.slice(5)),
      chatId,
      name: displayName(q.from),
      username: q.from?.username?.slice(0, 64) ?? null,
    })
    await answer()
    await sendAlertMessage(
      chatId,
      claimed
        ? "Almost done. Go back to the website and choose Yes, link it."
        : "This link has expired or was already used. Create a new one on the website.",
    )
    return
  }

  if (q.data.startsWith("set:")) {
    const kind = BOT_SWITCHES.find((s) => s.kind === q.data!.slice(4))?.kind
    const profile = await getProfileByChat(chatId)
    if (!kind || !profile) return void (await answer())
    const settings = readSettings(profile.settings)
    const rule = settings.rules[kind]
    const turnOn = !(rule.on && rule.telegram)
    // Switching Telegram on also switches the alert on; switching it off
    // leaves the bell and push as they are.
    settings.rules[kind] = { ...rule, on: turnOn ? true : rule.on, telegram: turnOn }
    await saveProfileSettings(profile.id, settings, profile.time_zone)
    await answer("Saved")
    await call("editMessageText", {
      chat_id: chatId,
      message_id: q.message.message_id,
      text: SETTINGS_TEXT,
      reply_markup: { inline_keyboard: settingsKeyboard(settings) },
    })
    return
  }
  await answer()
}

/** One webhook update. Private chats only; anything else is ignored. */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (update.callback_query) return onCallback(update.callback_query)
  const chat = update.message?.chat
  const text = update.message?.text
  if (!chat || chat.type !== "private" || typeof text !== "string") return
  await onMessage(String(chat.id), text.slice(0, 256))
}
