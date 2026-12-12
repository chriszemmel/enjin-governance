import type { MetadataRoute } from "next"
import { APP_DESCRIPTION, APP_NAME } from "@/lib/config"

/**
 * /manifest.webmanifest - lets browsers install the site. Colours match the
 * default dark theme (the dark themeColor in app/layout.tsx). The PNG icons
 * in public/icons are the favicon at the sizes launchers ask for; the
 * maskable one is full-bleed so a launcher can cut its own shape.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: "Enjin Gov",
    description: APP_DESCRIPTION,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0a0820",
    theme_color: "#0a0820",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Proposals", url: "/proposals" },
      { name: "Treasury", url: "/treasury" },
    ],
  }
}
