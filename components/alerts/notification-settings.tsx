"use client"

import { useState } from "react"
import Link from "next/link"
import { Bell, Info, Loader2 } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Switch } from "@/components/ui/switch"
import {
  FOLLOW_KINDS,
  LARGE_VOTE_TOKENS,
  PLATFORM_KINDS,
  followCount,
  presetOf,
  rulesOfPreset,
  type AlertKind,
  type AlertSettings,
} from "@/lib/alerts/settings"
import type { ProfileView } from "@/lib/alerts/view"
import { shortenAddress } from "@/lib/chain/ss58"
import { useDevice } from "@/lib/pwa/use-install"
import { unsubscribeFromPush } from "@/lib/pwa/push-client"
import {
  useDeleteAlertData,
  useLinkAlertWallet,
  useSaveAlertSettings,
} from "@/lib/query/hooks/use-alerts"
import { useMe } from "@/lib/query/hooks/use-session"
import { cn } from "@/lib/utils"
import { InstallCard } from "./install-card"
import { KIND_COPY } from "./kinds"
import { ChannelHeader, PushCard } from "./push-card"
import { TelegramCard } from "./telegram-card"

const card = "rounded-2xl bg-card border border-border p-5 sm:p-6"

export function NotificationSettings({ profile }: { profile: ProfileView }) {
  const device = useDevice()
  const save = useSaveAlertSettings()
  const settings = profile.settings
  const update = (next: AlertSettings) =>
    save.mutate(next, { onError: (err) => toast.error(err.message) })

  const connected = {
    push: profile.push.devices.length > 0,
    telegram: profile.telegram.state === "linked",
  }
  const preset = presetOf(settings)

  return (
    <div className="space-y-6">
      {device?.inApp && (
        <div className="rounded-xl bg-amber-500/5 border border-amber-500/30 p-4 flex items-start gap-3">
          <Info className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-foreground leading-relaxed">
            This page is open inside {device.inApp}. That browser cannot install the app or
            receive push, and it may not keep your settings. Open the page in your own browser
            before you set up alerts.
          </p>
        </div>
      )}

      <InstallCard />

      <section className={cn(card, "space-y-6")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">Where alerts go</h2>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            Three ways to be reached. The bell is always on; push and Telegram are for when the
            site is closed.
          </p>
        </div>
        <ChannelHeader
          icon={<Bell className="w-4 h-4" />}
          title="The bell on this site"
          state="Always on"
          on
          hint="Every alert you switch on lands here and is kept for 30 days."
        />
        <div className="border-t border-border pt-6">
          <PushCard profile={profile} device={device} />
        </div>
        <div className="border-t border-border pt-6">
          <TelegramCard profile={profile} />
        </div>
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">What to be notified about</h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              The switch turns an alert on. Push and Telegram add those channels to it.
            </p>
          </div>
          <div role="group" aria-label="Preset" className="inline-flex rounded-lg border border-border p-0.5 bg-surface-1">
            {(["essentials", "everything"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={preset === p}
                onClick={() => update({ ...settings, rules: rulesOfPreset(p) })}
                className={cn(
                  "min-h-9 px-3 rounded-md text-xs font-medium transition-colors capitalize",
                  preset === p
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p}
              </button>
            ))}
            {preset === "custom" && (
              <span className="min-h-9 px-3 inline-flex items-center rounded-md text-xs font-medium bg-surface-3 text-foreground">
                Custom
              </span>
            )}
          </div>
        </div>

        <RuleGroup
          title="The whole platform"
          kinds={PLATFORM_KINDS}
          settings={settings}
          connected={connected}
          onChange={update}
        />
        <RuleGroup
          title="Referenda you follow"
          note="Follow a referendum with the Alerts button on its page."
          kinds={FOLLOW_KINDS}
          settings={settings}
          connected={connected}
          onChange={update}
        />
        {(!connected.push || !connected.telegram) && (
          <p className="mt-4 text-xs text-muted-foreground">
            A greyed-out channel is not connected yet. Your choice is kept and applies once it is.
          </p>
        )}
      </section>

      <Preferences profile={profile} onChange={update} />
      <WalletLink profile={profile} />
      <Followed profile={profile} />
      <StoredData profile={profile} />
      {save.isPending && (
        <p className="sr-only" aria-live="polite">
          Saving
        </p>
      )}
    </div>
  )
}

function RuleGroup({
  title,
  note,
  kinds,
  settings,
  connected,
  onChange,
}: {
  title: string
  note?: string
  kinds: readonly AlertKind[]
  settings: AlertSettings
  connected: { push: boolean; telegram: boolean }
  onChange: (next: AlertSettings) => void
}) {
  const set = (kind: AlertKind, patch: Partial<AlertSettings["rules"][AlertKind]>) =>
    onChange({ ...settings, rules: { ...settings.rules, [kind]: { ...settings.rules[kind], ...patch } } })
  return (
    <div className="mt-6">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {note && <p className="text-xs text-muted-foreground mt-1">{note}</p>}
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {kinds.map((kind) => {
          const rule = settings.rules[kind]
          const id = `rule-${kind}`
          return (
            <li key={kind} className="py-3.5">
              <div className="flex items-start gap-3">
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-sm text-foreground">{KIND_COPY[kind].label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">
                    {KIND_COPY[kind].hint}
                  </span>
                </label>
                <Switch
                  id={id}
                  checked={rule.on}
                  onCheckedChange={(on) => set(kind, { on })}
                  className="mt-1"
                />
              </div>
              {rule.on && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Bell, plus</span>
                  <ChannelPill
                    label="Push"
                    pressed={rule.push}
                    connected={connected.push}
                    onClick={() => set(kind, { push: !rule.push })}
                  />
                  <ChannelPill
                    label="Telegram"
                    pressed={rule.telegram}
                    connected={connected.telegram}
                    onClick={() => set(kind, { telegram: !rule.telegram })}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ChannelPill({
  label,
  pressed,
  connected,
  onClick,
}: {
  label: string
  pressed: boolean
  connected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      title={connected ? undefined : `${label} is not connected yet`}
      className={cn(
        "inline-flex items-center min-h-9 px-3 rounded-full border text-xs font-medium transition-colors",
        pressed
          ? "bg-primary/10 border-purple-border text-foreground"
          : "bg-transparent border-border text-muted-foreground hover:text-foreground",
        !connected && "opacity-50",
      )}
    >
      {label}
      <span className="sr-only">{pressed ? ", on" : ", off"}</span>
    </button>
  )
}

function Row({
  id,
  label,
  hint,
  children,
}: {
  id?: string
  label: string
  hint: string
  children: React.ReactNode
}) {
  return (
    <li className="py-3.5 flex items-start gap-3">
      <label htmlFor={id} className={cn("min-w-0 flex-1", id && "cursor-pointer")}>
        <span className="block text-sm text-foreground">{label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">{hint}</span>
      </label>
      <div className="mt-1 flex-shrink-0">{children}</div>
    </li>
  )
}

const timeInput =
  "h-9 rounded-lg bg-input border border-border px-2 text-sm text-foreground disabled:opacity-50"

function Preferences({
  profile,
  onChange,
}: {
  profile: ProfileView
  onChange: (next: AlertSettings) => void
}) {
  const s = profile.settings
  const hasWallet = profile.wallet !== null
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold text-foreground">Preferences</h2>
      <ul className="mt-2 divide-y divide-border">
        <li className="py-3.5">
          <p className="text-sm text-foreground">Which votes</p>
          <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
            Applies wherever &quot;Someone votes&quot; is on for a referendum.
          </p>
          <div role="radiogroup" aria-label="Which votes" className="mt-2.5 flex flex-wrap gap-2">
            {(
              [
                ["all", "All votes, grouped"],
                ["large", `Only ${LARGE_VOTE_TOKENS.toLocaleString("en-US")} ENJ or more`],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={s.voteMode === mode}
                onClick={() => onChange({ ...s, voteMode: mode })}
                className={cn(
                  "inline-flex items-center min-h-9 px-3 rounded-full border text-xs font-medium transition-colors",
                  s.voteMode === mode
                    ? "bg-primary/10 border-purple-border text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </li>
        <li className="py-3.5">
          <div className="flex items-start gap-3">
            <label htmlFor="quiet-hours" className="min-w-0 flex-1 cursor-pointer">
              <span className="block text-sm text-foreground">Quiet hours</span>
              <span className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">
                Push and Telegram wait until quiet hours end, then send one summary. The bell
                keeps collecting. Time zone: {profile.timeZone.replace(/_/g, " ")}.
              </span>
            </label>
            <Switch
              id="quiet-hours"
              className="mt-1"
              checked={s.quietHours.on}
              onCheckedChange={(on) => onChange({ ...s, quietHours: { ...s.quietHours, on } })}
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
            <label htmlFor="quiet-start" className="sr-only">
              Quiet hours start
            </label>
            <input
              id="quiet-start"
              type="time"
              className={timeInput}
              disabled={!s.quietHours.on}
              value={s.quietHours.start}
              onChange={(e) =>
                e.target.value && onChange({ ...s, quietHours: { ...s.quietHours, start: e.target.value } })
              }
            />
            <span>to</span>
            <label htmlFor="quiet-end" className="sr-only">
              Quiet hours end
            </label>
            <input
              id="quiet-end"
              type="time"
              className={timeInput}
              disabled={!s.quietHours.on}
              value={s.quietHours.end}
              onChange={(e) =>
                e.target.value && onChange({ ...s, quietHours: { ...s.quietHours, end: e.target.value } })
              }
            />
          </div>
        </li>
        <Row
          id="generic-lock"
          label="Keep lock-screen text generic"
          hint='Push then only says "Referendum update". The details are in the app.'
        >
          <Switch
            id="generic-lock"
            checked={s.genericLockScreen}
            onCheckedChange={(genericLockScreen) => onChange({ ...s, genericLockScreen })}
          />
        </Row>
        <Row
          id="follow-voted"
          label="Follow referenda I vote on"
          hint={
            hasWallet
              ? "Your first vote on a referendum turns on its key moments."
              : "Needs a linked wallet, because the site has to know which votes are yours."
          }
        >
          <Switch
            id="follow-voted"
            disabled={!hasWallet}
            checked={hasWallet && s.followVoted}
            onCheckedChange={(followVoted) => onChange({ ...s, followVoted })}
          />
        </Row>
        <Row
          id="follow-own"
          label="Follow referenda I submit"
          hint={
            hasWallet
              ? "Your own proposals are followed from the start, votes and comments included."
              : "Needs a linked wallet, because submitting needs one."
          }
        >
          <Switch
            id="follow-own"
            disabled={!hasWallet}
            checked={hasWallet && s.followOwn}
            onCheckedChange={(followOwn) => onChange({ ...s, followOwn })}
          />
        </Row>
      </ul>
      <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
        Push and Telegram each send at most 40 vote, withdrawal and comment alerts a day. The rest
        stays in the bell. Status changes and the 24-hour reminder are never limited.
      </p>
    </section>
  )
}

function WalletLink({ profile }: { profile: ProfileView }) {
  const me = useMe()
  const link = useLinkAlertWallet()
  const run = (action: "link" | "unlink") =>
    link.mutate(action, { onError: (err) => toast.error(err.message) })
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold text-foreground">Wallet (optional)</h2>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
        Alerts work without a wallet. Linking one keeps the same alerts on every device where you
        sign in, and lets the site follow the referenda you vote on or submit. Nothing is signed
        for this beyond the usual sign-in message, and no transaction is made.
      </p>
      <div className="mt-4">
        {profile.wallet ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-foreground font-mono">{shortenAddress(profile.wallet)}</span>
            <button
              type="button"
              disabled={link.isPending}
              onClick={() => run("unlink")}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-surface-2 border border-border text-sm text-foreground hover:border-purple-border transition-colors disabled:opacity-60"
            >
              Unlink wallet
            </button>
          </div>
        ) : me.data ? (
          <button
            type="button"
            disabled={link.isPending}
            onClick={() => run("link")}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-purple-dim transition-colors disabled:opacity-60"
          >
            {link.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            Link {shortenAddress(me.data.address)}
          </button>
        ) : (
          <Link
            href="/account?next=/account/notifications"
            className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-surface-2 border border-border text-sm text-foreground hover:border-purple-border transition-colors"
          >
            Sign in with your wallet first
          </Link>
        )}
      </div>
    </section>
  )
}

function Followed({ profile }: { profile: ProfileView }) {
  if (profile.follows.length === 0) return null
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold text-foreground">Referenda you follow</h2>
      <ul className="mt-2 divide-y divide-border">
        {profile.follows.map((f) => (
          <li key={f.index}>
            <Link
              href={`/proposals/${f.index}?network=${profile.network}`}
              className="flex items-center justify-between gap-3 min-h-11 py-2 text-sm text-foreground hover:text-primary-text transition-colors"
            >
              <span>Referendum #{f.index}</span>
              <span className="text-xs text-muted-foreground">
                {followCount(f.kinds)} on
                {f.source === "vote" && ", since your vote"}
                {f.source === "own" && ", your proposal"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StoredData({ profile }: { profile: ProfileView }) {
  const remove = useDeleteAlertData()
  const [done, setDone] = useState(false)
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold text-foreground">What we keep</h2>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
        Your switches and followed referenda, your time zone, a cookie that recognises this
        browser, the name of each push device and its push address, the name and username of a
        linked Telegram chat, and your wallet address if you link one. Alerts in the bell are
        kept for 30 days. Messages only contain what is public on the chain or on this site.
      </p>
      {done ? (
        <p className="mt-4 text-sm text-foreground" aria-live="polite">
          Deleted. Push is off on every device of this set, the Telegram chat is unlinked and no
          alerts are queued.
        </p>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              disabled={!profile.exists}
              className="mt-4 inline-flex items-center justify-center min-h-11 px-4 rounded-lg border border-border text-sm text-destructive-text hover:bg-destructive/10 transition-colors disabled:opacity-50"
            >
              Delete my alert data
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete everything we keep for alerts?</AlertDialogTitle>
              <AlertDialogDescription>
                Your switches, followed referenda, push devices, the Telegram link, the linked
                wallet address and the alerts in the bell are deleted now. Your wallet, your
                votes and your profile are not touched.
                {!profile.wallet &&
                  " If you set up alerts in another browser without a wallet, repeat this there."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep my alerts</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  void unsubscribeFromPush().catch(() => {})
                  remove.mutate(undefined, {
                    onSuccess: () => setDone(true),
                    onError: (err) => toast.error(err.message),
                  })
                }}
              >
                Delete everything
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  )
}
