export * as Dpapi from "./dpapi.bun.js"

import { dlopen, ptr, toArrayBuffer, type Pointer } from "bun:ffi"
import type { Dpapi } from "./dpapi.js"

/** Never ask the person anything: the same flag .NET's `ProtectedData` passes, so its blobs and these are the same. */
const CRYPTPROTECT_UI_FORBIDDEN = 1

/**
 * Windows' own protection of a user's secrets (DPAPI, current user), called directly. Undefined where the library does
 * not open. crypt32 and kernel32 are KnownDLLs, so they always load from System32.
 */
export function open(): Dpapi | undefined {
  try {
    const args = ["ptr", "ptr", "ptr", "ptr", "ptr", "u32", "ptr"] as const
    const crypt32 = dlopen("crypt32.dll", {
      CryptProtectData: { args, returns: "i32" },
      CryptUnprotectData: { args, returns: "i32" },
    })
    const kernel32 = dlopen("kernel32.dll", { LocalFree: { args: ["ptr"], returns: "ptr" } })

    // A DATA_BLOB is a 32-bit length, 4 bytes of padding and a pointer.
    const run = (call: typeof crypt32.symbols.CryptProtectData, bytes: Uint8Array) => {
      const input = new BigUint64Array([BigInt(bytes.length), BigInt(ptr(bytes))])
      const output = new BigUint64Array(2)
      if (!call(input, null, null, null, null, CRYPTPROTECT_UI_FORBIDDEN, output)) throw new Error("Windows refused")
      const address = Number(output[1]) as Pointer
      try {
        return new Uint8Array(toArrayBuffer(address, 0, Number(output[0]! & 0xffffffffn)).slice(0))
      } finally {
        kernel32.symbols.LocalFree(address)
      }
    }

    return {
      protect: (secret) => run(crypt32.symbols.CryptProtectData, secret),
      unprotect: (blob) => run(crypt32.symbols.CryptUnprotectData, blob),
    }
  } catch {
    return undefined
  }
}
