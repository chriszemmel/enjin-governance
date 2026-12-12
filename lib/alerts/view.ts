/**
 * What the page gets to know about an alert profile: the JSON of
 * GET /api/notify/profile. No secret leaves the server: a push device is
 * named by its id and label, the Telegram chat by the name it showed.
 */

import "server-only"
import {
  getLinkCode,
  getTelegram,
  listFollows,
  listPush,
  type AlertProfileRow,
} from "@/lib/db/alerts"
import { encodePublicKeyForChain } from "@/lib/chain/ss58"
import { alertsChain } from "./config"
import { vapidKeys } from "./push"
import { readFollowKinds, readSettings, type AlertSettings, type FollowKinds } from "./settings"
import { alertsBotToken } from "./telegram"

export type TelegramView =
  | { state: "unavailable" | "off" | "waiting" }
  | { state: "confirm" | "linked" | "paused" | "blocked"; name: string; username: string | null }

export type PushDeviceView = {
  id: string
  label: string
  createdAt: string
  lastOkAt: string | null
  /** The device itself reported that a test alert arrived. */
  verified: boolean
  /** Its endpoint's last characters, so the page can tell which one is this browser. */
  endpointTail: string
}

export type ProfileView = {
  /** False until the first choice is saved; then the profile exists. */
  exists: boolean
  network: string
  settings: AlertSettings
  timeZone: string
  /** Linked wallet in the network's address format, or null. */
  wallet: string | null
  telegram: TelegramView
  push: { publicKey: string; devices: PushDeviceView[] }
  follows: { index: number; kinds: FollowKinds; source: string }[]
}

const endpointTail = (endpoint: string): string => endpoint.slice(-16)

async function telegramView(profileId: string | null): Promise<TelegramView> {
  if (!alertsBotToken()) return { state: "unavailable" }
  if (!profileId) return { state: "off" }
  const link = await getTelegram(profileId)
  if (link) {
    const state = link.blocked ? "blocked" : link.paused ? "paused" : "linked"
    return { state, name: link.name, username: link.username }
  }
  const code = await getLinkCode(profileId)
  if (!code) return { state: "off" }
  return code.chat_id
    ? { state: "confirm", name: code.chat_name ?? "Telegram user", username: code.chat_username }
    : { state: "waiting" }
}

export async function profileView(profile: AlertProfileRow | null): Promise<ProfileView> {
  const chain = alertsChain()
  const [telegram, devices, follows, keys] = await Promise.all([
    telegramView(profile?.id ?? null),
    profile ? listPush(profile.id) : [],
    profile ? listFollows(profile.id, chain.id) : [],
    vapidKeys(),
  ])
  let wallet: string | null = null
  if (profile?.public_key) {
    try {
      wallet = encodePublicKeyForChain(`0x${profile.public_key}`, chain.id)
    } catch {
      wallet = null
    }
  }
  return {
    exists: profile !== null,
    network: chain.id,
    settings: readSettings(profile?.settings),
    timeZone: profile?.time_zone ?? "UTC",
    wallet,
    telegram,
    push: {
      publicKey: keys.publicKey,
      devices: devices.map((d) => ({
        id: d.id,
        label: d.label,
        createdAt: d.created_at.toISOString(),
        lastOkAt: d.last_ok_at?.toISOString() ?? null,
        verified: d.verified_at !== null,
        endpointTail: endpointTail(d.endpoint),
      })),
    },
    follows: follows.map((f) => ({
      index: f.referendum_index,
      kinds: readFollowKinds(f.kinds),
      source: f.source,
    })),
  }
}
