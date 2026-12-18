import type { DiscoverOptions } from "./service.js"

export function matchesVersion(version: string | undefined, options: DiscoverOptions) {
  if (options.version === undefined) return true
  if (typeof options.version === "function") return options.version(version)

  return version !== undefined && version === options.version
}

/**
 * Whether a service of version `running` is older than `bundled`, the server a client would start. Builds without a
 * release number, such as `local` and `0.0.0-dev-<n>`, have no order: they are never older, and nothing is older than
 * them. The Rust client's rule (packages/cli-rs/crates/service/src/discover.rs `older`).
 */
export function older(running: string, bundled: string) {
  const release = (version: string) => {
    const parts = (version.split(/[-+]/)[0] ?? "").split(".")

    if (parts.length !== 3 || !parts.every((part) => /^\d+$/.test(part))) return undefined
    const numbers = parts.map(Number)

    return numbers.every((part) => part === 0) ? undefined : numbers
  }
  const left = release(running)
  const right = release(bundled)

  if (left === undefined || right === undefined) return false
  const at = left.findIndex((part, index) => part !== right[index])

  return at !== -1 && left[at] < right[at]
}

/**
 * A version requirement that accepts any service not older than `bundled`. One service serves every RHOBEAR program on
 * the computer, so a client replaces only an older one, and never stops a newer service that another program started.
 * A service that reports no version is not known to be older, so it is accepted too; one that cannot be used (no health
 * endpoint) then fails to connect rather than being stopped.
 */
export function notOlderThan(bundled: string) {
  return (version: string | undefined) => version === undefined || !older(version, bundled)
}
