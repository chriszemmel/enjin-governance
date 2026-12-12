import { pageMetadata } from "@/lib/seo/metadata"

// The page is a client component, so its metadata lives here.
export const metadata = pageMetadata({
  title: "Install the app",
  description:
    "Put Enjin Governance on your phone or computer: the same website with its own icon and window. Step by step for iPhone, Android and desktop browsers.",
  path: "/install",
})

export default function InstallLayout({ children }: { children: React.ReactNode }) {
  return children
}
