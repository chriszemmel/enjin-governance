"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { env } from "@/lib/env"
import type { AlertSettings, FollowKinds } from "@/lib/alerts/settings"
import type { ProfileView } from "@/lib/alerts/view"
import { readApiError } from "@/lib/utils/api-error"

/** Alerts are switched on for this deployment (NEXT_PUBLIC_ALERTS). */
export const ALERTS_ON = env.NEXT_PUBLIC_ALERTS === "ON"

const PROFILE_KEY = ["alerts", "profile"] as const
const INBOX_KEY = ["alerts", "inbox"] as const

export type InboxItem = {
  id: string
  kind: string
  index: number | null
  title: string
  body: string
  path: string
  createdAt: string
  read: boolean
}

const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return "UTC"
  }
}

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await readApiError(res))
  return (await res.json()) as T
}

type WithProfile = { profile: ProfileView }

/**
 * This browser's alert profile. `data` is null when alerts are not
 * available (switched off, or the tables are missing): the interface then
 * hides itself instead of showing switches that cannot work.
 */
export function useAlertProfile(options: { poll?: boolean } = {}) {
  return useQuery<ProfileView | null>({
    queryKey: PROFILE_KEY,
    queryFn: async () => {
      const res = await fetch("/api/notify/profile")
      if (res.status === 503) return null
      if (!res.ok) throw new Error(await readApiError(res))
      return ((await res.json()) as WithProfile).profile
    },
    enabled: ALERTS_ON,
    staleTime: 30_000,
    // While a Telegram link is being made, the page waits for the chat.
    refetchInterval: options.poll ? 2_000 : false,
    retry: 1,
  })
}

/** A mutation whose answer carries the profile: it replaces the cached one. */
function useProfileMutation<V>(run: (vars: V) => Promise<WithProfile>) {
  const qc = useQueryClient()
  return useMutation<WithProfile, Error, V>({
    mutationFn: run,
    onSuccess: (data) => qc.setQueryData(PROFILE_KEY, data.profile),
  })
}

export function useSaveAlertSettings() {
  const qc = useQueryClient()
  return useMutation<WithProfile, Error, AlertSettings, { previous: ProfileView | null | undefined }>({
    mutationFn: (settings) =>
      send("/api/notify/profile", "PUT", { settings, timeZone: timeZone() }),
    // A switch moves at once and moves back if the save fails.
    onMutate: async (settings) => {
      await qc.cancelQueries({ queryKey: PROFILE_KEY })
      const previous = qc.getQueryData<ProfileView | null>(PROFILE_KEY)
      if (previous) qc.setQueryData(PROFILE_KEY, { ...previous, settings })
      return { previous }
    },
    onError: (_err, _vars, context) => qc.setQueryData(PROFILE_KEY, context?.previous),
    onSuccess: (data) => qc.setQueryData(PROFILE_KEY, data.profile),
  })
}

export function useLinkAlertWallet() {
  return useProfileMutation<"link" | "unlink">((wallet) =>
    send("/api/notify/profile", "PUT", { wallet, timeZone: timeZone() }),
  )
}

export function useDeleteAlertData() {
  const qc = useQueryClient()
  return useMutation<unknown, Error, void>({
    mutationFn: () => send("/api/notify/profile", "DELETE"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PROFILE_KEY })
      void qc.invalidateQueries({ queryKey: INBOX_KEY })
    },
  })
}

/** The Alerts button: `kinds` null stops alerts for the referendum. */
export function useFollowReferendum() {
  return useProfileMutation<{ index: number; kinds: FollowKinds | null }>((vars) =>
    send("/api/notify/follow", "PUT", { ...vars, timeZone: timeZone() }),
  )
}

export function useTelegramLink() {
  const qc = useQueryClient()
  const set = (data: WithProfile) => qc.setQueryData(PROFILE_KEY, data.profile)
  return {
    start: useMutation<WithProfile & { link: string; expiresAt: string }, Error, void>({
      mutationFn: () =>
        send("/api/notify/telegram", "POST", { action: "start", timeZone: timeZone() }),
      onSuccess: set,
    }),
    answer: useMutation<WithProfile, Error, "confirm" | "reject">({
      mutationFn: (action) => send("/api/notify/telegram", "POST", { action }),
      onSuccess: set,
      onError: () => void qc.invalidateQueries({ queryKey: PROFILE_KEY }),
    }),
    disconnect: useMutation<WithProfile, Error, void>({
      mutationFn: () => send("/api/notify/telegram", "DELETE"),
      onSuccess: set,
    }),
  }
}

export function usePushDevices() {
  const qc = useQueryClient()
  const set = (data: WithProfile) => qc.setQueryData(PROFILE_KEY, data.profile)
  return {
    register: useMutation<WithProfile & { id: string }, Error, PushSubscriptionJSON>({
      mutationFn: (subscription) =>
        send("/api/notify/push", "POST", { subscription, timeZone: timeZone() }),
      onSuccess: set,
    }),
    remove: useMutation<WithProfile, Error, string>({
      mutationFn: (id) => send("/api/notify/push", "DELETE", { id }),
      onSuccess: set,
    }),
    test: useMutation<{ accepted: boolean }, Error, string>({
      mutationFn: (id) => send("/api/notify/push/test", "POST", { id }),
    }),
  }
}

/** The bell's content. Polls once a minute while the tab is open. */
export function useInbox(enabled: boolean) {
  return useQuery<{ items: InboxItem[]; unread: number } | null>({
    queryKey: INBOX_KEY,
    queryFn: async () => {
      const res = await fetch("/api/notify/inbox")
      if (res.status === 503) return null
      if (!res.ok) throw new Error(await readApiError(res))
      return (await res.json()) as { items: InboxItem[]; unread: number }
    },
    enabled: ALERTS_ON && enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  })
}

export function useMarkInboxRead() {
  const qc = useQueryClient()
  return useMutation<unknown, Error, void>({
    mutationFn: () => send("/api/notify/inbox", "POST"),
    onMutate: () => {
      const current = qc.getQueryData<{ items: InboxItem[]; unread: number } | null>(INBOX_KEY)
      if (current) {
        qc.setQueryData(INBOX_KEY, {
          unread: 0,
          items: current.items.map((i) => ({ ...i, read: true })),
        })
      }
    },
  })
}
