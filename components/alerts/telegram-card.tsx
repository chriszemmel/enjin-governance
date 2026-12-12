"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Loader2, Send } from "lucide-react"
import { toast } from "sonner"
import type { ProfileView } from "@/lib/alerts/view"
import { useAlertProfile, useTelegramLink } from "@/lib/query/hooks/use-alerts"
import { StepNumber } from "./install-card"
import { ChannelHeader } from "./push-card"

const primary =
  "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-purple-dim transition-colors disabled:opacity-60"
const quiet =
  "inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-surface-2 border border-border text-sm text-foreground hover:border-purple-border transition-colors disabled:opacity-60"

/**
 * Telegram: linking takes a tap on both sides. The chat says "Link this
 * chat", then this page asks whether that chat is really yours. Until both
 * happened nothing is sent anywhere.
 */
export function TelegramCard({ profile }: { profile: ProfileView }) {
  const { start, answer, disconnect } = useTelegramLink()
  // The t.me link is only known to the tab that asked for it.
  const [link, setLink] = useState<{ url: string; expiresAt: number } | null>(null)
  const [expired, setExpired] = useState(false)
  const state = profile.telegram.state
  const waiting = state === "waiting"
  // While the chat has not answered, look every two seconds.
  useAlertProfile({ poll: waiting && !expired })

  useEffect(() => {
    if (!waiting || !link) return
    const left = link.expiresAt - Date.now()
    const timer = setTimeout(() => setExpired(true), Math.max(0, left))
    return () => clearTimeout(timer)
  }, [waiting, link])

  const begin = () => {
    setExpired(false)
    start.mutate(undefined, {
      onSuccess: (data) => setLink({ url: data.link, expiresAt: Date.parse(data.expiresAt) }),
      onError: (err) => toast.error(err.message),
    })
  }
  const who =
    "name" in profile.telegram
      ? `${profile.telegram.name}${profile.telegram.username ? ` (@${profile.telegram.username})` : ""}`
      : ""

  let body: React.ReactNode
  if (state === "unavailable") {
    body = (
      <p className="text-sm text-muted-foreground">Telegram alerts are not set up on this site.</p>
    )
  } else if (state === "off" || (waiting && (!link || expired))) {
    body = (
      <div className="space-y-3">
        {waiting && (
          <p className="text-sm text-muted-foreground">
            {expired
              ? "The link expired after 10 minutes. Create a new one."
              : "A link was created in another tab or before this page was reloaded. Create a new one here."}
          </p>
        )}
        <button type="button" onClick={begin} disabled={start.isPending} className={primary}>
          {start.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Connect Telegram
        </button>
      </div>
    )
  } else if (waiting && link) {
    body = (
      <div className="rounded-xl bg-surface-1 border border-border p-4 space-y-4">
        <ol className="space-y-2.5 text-sm text-foreground">
          <li className="flex items-start gap-3">
            <StepNumber n={1} />
            <span>Open the bot in Telegram and press Start.</span>
          </li>
          <li className="flex items-start gap-3">
            <StepNumber n={2} />
            <span>
              The bot asks whether to link this chat. Tap <span className="font-medium">Link this chat</span>.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <StepNumber n={3} />
            <span>Come back to this page and confirm that the chat is yours.</span>
          </li>
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <a href={link.url} target="_blank" rel="noopener noreferrer" className={primary}>
            Open Telegram
            <ExternalLink className="w-4 h-4" />
          </a>
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Waiting for the chat. The link works for 10 minutes.
          </span>
        </div>
      </div>
    )
  } else if (state === "confirm") {
    body = (
      <div className="rounded-xl bg-primary/5 border border-purple-border p-4 space-y-3" aria-live="polite">
        <p className="text-sm text-foreground">
          A Telegram chat wants to link: <span className="font-medium">{who}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          Only say yes if this is your own chat. Never saw the bot ask? Choose That is not me.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={answer.isPending}
            onClick={() => answer.mutate("confirm", { onError: (err) => toast.error(err.message) })}
            className={primary}
          >
            Yes, link it
          </button>
          <button
            type="button"
            disabled={answer.isPending}
            onClick={() => answer.mutate("reject", { onError: (err) => toast.error(err.message) })}
            className={quiet}
          >
            That is not me
          </button>
        </div>
      </div>
    )
  } else {
    body = (
      <div className="space-y-3">
        <p className="text-sm text-foreground">
          Linked to <span className="font-medium">{who}</span>
        </p>
        {state === "paused" && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            Paused with /stop in the chat. Send /start to the bot to get alerts again. The link
            stays until you disconnect it here.
          </p>
        )}
        {state === "blocked" && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            Telegram refused the last message. This usually means the bot is blocked. Unblock it
            in Telegram and send /start.
          </p>
        )}
        {state === "linked" && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            In the chat: /settings chooses what it gets, /stop pauses, /start resumes.
          </p>
        )}
        <button
          type="button"
          disabled={disconnect.isPending}
          onClick={() => disconnect.mutate(undefined, { onError: (err) => toast.error(err.message) })}
          className={quiet}
        >
          Disconnect
        </button>
      </div>
    )
  }

  const label =
    state === "linked"
      ? "Linked"
      : state === "paused"
        ? "Paused"
        : state === "blocked"
          ? "Blocked"
          : state === "confirm" || (waiting && link && !expired)
            ? "Waiting"
            : "Off"
  return (
    <div className="space-y-4">
      <ChannelHeader
        icon={<Send className="w-4 h-4" />}
        title="Telegram"
        state={label}
        on={state === "linked"}
        hint="Works in any browser, no app install needed. Usually within 5 minutes of the event."
      />
      {body}
    </div>
  )
}
