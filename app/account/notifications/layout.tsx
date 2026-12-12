import { pageMetadata } from "@/lib/seo/metadata"

// The page is a client component, so its metadata lives here.
export const metadata = pageMetadata({
  title: "Notifications",
  description:
    "Choose which referendum alerts you get and where: the bell on the site, push on your device or Telegram.",
  path: "/account/notifications",
})

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children
}
