"use client"

/**
 * How a moderator looks at an attachment that isn't an image (a PDF).
 *
 * Nothing opens by accident: the card first says what the file is and what
 * it may do when opened (a byte scan on the server, /api/moderation/media
 * ?inspect=1). "View in browser" asks first, and warns again if the scan
 * found something; the browser's own PDF viewer is the safest place to
 * look. "Download" saves it with the extension of what it really is, and
 * says not to open it in a desktop PDF reader.
 *
 * Plain links and the app's dialog only, so it works the same in Safari on
 * a Mac and on an iPhone: the confirm button is itself the link, opened by
 * the tap, which no pop-up blocker stops.
 */

import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, Download, ExternalLink, FileText, Loader2, ShieldCheck } from "lucide-react"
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
import { formatBytes } from "@/components/governance/attachment-gallery"
import { readApiError } from "@/lib/utils/api-error"
import { cn } from "@/lib/utils"

type Inspection = {
  name: string
  content_type: string
  size_bytes: number
  risks: { id: string; label: string; severe: boolean }[]
}

const mediaUrl = (key: string, mode?: "inspect" | "download") =>
  `/api/moderation/media?key=${encodeURIComponent(key)}${mode ? `&${mode}=1` : ""}`

export function FileReview({ fileKey }: { fileKey: string }) {
  const inspection = useQuery<Inspection>({
    queryKey: ["moderation", "media", fileKey],
    queryFn: async () => {
      const res = await fetch(mediaUrl(fileKey, "inspect"), { cache: "no-store" })
      if (!res.ok) throw new Error(await readApiError(res))
      return (await res.json()) as Inspection
    },
  })

  if (inspection.isPending) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        Checking the file…
      </div>
    )
  }
  if (inspection.isError) {
    return (
      <p className="text-sm text-muted-foreground">
        The file couldn&apos;t be checked: {inspection.error.message}
      </p>
    )
  }

  const file = inspection.data
  const severe = file.risks.some((r) => r.severe)
  const isPdf = file.content_type === "application/pdf"

  return (
    <div className="rounded-xl border border-border bg-surface-1 p-3 space-y-3">
      <div className="flex items-start gap-2 text-sm">
        <FileText className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="font-medium text-foreground break-all">{file.name}</p>
          <p className="text-xs text-muted-foreground">
            {file.content_type} · {formatBytes(file.size_bytes)}
          </p>
        </div>
      </div>

      {isPdf && <RiskList risks={file.risks} />}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2.5 text-sm hover:bg-surface-2"
            >
              <ExternalLink className="w-4 h-4" />
              View in browser
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {severe ? "This file may run code. Open it anyway?" : "Open this file?"}
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm">
                  {severe ? (
                    <p>
                      The check found: {file.risks.map((r) => r.label.toLowerCase()).join("; ")}.
                      Files like this are usually not proposal content. Deleting it is the safe
                      choice.
                    </p>
                  ) : (
                    <p>It opens in a new tab, in your browser&apos;s own viewer.</p>
                  )}
                  <p>Only open files in the browser, never in a desktop PDF program.</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction asChild>
                <a
                  href={mediaUrl(fileKey)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(severe && "bg-destructive text-white hover:bg-destructive/90")}
                >
                  {severe ? "Open anyway" : "Open"}
                </a>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <a
          href={mediaUrl(fileKey, "download")}
          download={file.name}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2.5 text-sm hover:bg-surface-2"
        >
          <Download className="w-4 h-4" />
          Download
        </a>
      </div>
      <p className="text-xs text-muted-foreground">
        Downloaded files: don&apos;t open them in Acrobat or another desktop PDF program.
      </p>
    </div>
  )
}

function RiskList({ risks }: { risks: Inspection["risks"] }) {
  if (risks.length === 0) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
        No scripts, automatic actions or embedded files found. A quick scan, not a guarantee.
      </p>
    )
  }
  return (
    <ul className="space-y-1">
      {risks.map((r) => (
        <li
          key={r.id}
          className={cn(
            "flex items-start gap-1.5 text-xs",
            r.severe ? "text-destructive font-medium" : "text-amber-800 dark:text-amber-400",
          )}
        >
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          {r.label}
        </li>
      ))}
    </ul>
  )
}
