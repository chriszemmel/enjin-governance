/**
 * Whether alerts are switched on, and for which network. One flag for the
 * page and the server: NEXT_PUBLIC_ALERTS. The detector watches one
 * network, the deployment's default.
 */

import { env } from "@/lib/env"
import { CHAINS, type ChainConfig } from "@/lib/chain/chains"

export function alertsEnabled(): boolean {
  return env.NEXT_PUBLIC_ALERTS === "ON"
}

/** The network alerts cover. */
export function alertsChain(): ChainConfig {
  return CHAINS[env.NEXT_PUBLIC_DEFAULT_NETWORK]
}
