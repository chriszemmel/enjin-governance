import { describe, expect, it } from "vitest"
import { Keyring } from "@polkadot/api"
import { cryptoWaitReady } from "@polkadot/util-crypto"
import { u8aToHex } from "@polkadot/util"
import { devPublicKeys, isDevPublicKey } from "@/lib/auth/dev-keys"

const NAMES = ["Alice", "Bob", "Charlie", "Dave", "Eve", "Ferdie"]

describe("development accounts", () => {
  it("lists exactly the keys the keyring derives for //Alice to //Ferdie and their stashes", async () => {
    await cryptoWaitReady()
    const derived: string[] = []
    for (const type of ["sr25519", "ed25519"] as const) {
      const keyring = new Keyring({ type })
      for (const name of NAMES) {
        for (const path of [`//${name}`, `//${name}//stash`]) {
          derived.push(u8aToHex(keyring.addFromUri(path).publicKey))
        }
      }
    }
    expect(devPublicKeys().sort()).toEqual(derived.sort())
  })

  it("matches in any letter case, and nothing else", () => {
    expect(
      isDevPublicKey("0xD43593C715FDD31C61141ABD04A99FD6822C8558854CCDE39A5684E7A56DA27D"),
    ).toBe(true)
    expect(isDevPublicKey(`0x${"ab".repeat(32)}`)).toBe(false)
  })
})
