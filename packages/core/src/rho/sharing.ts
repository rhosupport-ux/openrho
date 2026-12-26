import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Whether other agents on this computer may use OpenRho, through `mcp serve` (cli/src/steer). Off until the person
 * turns it on; anything unreadable counts as off.
 */
const file = (home: string) => join(home, "sharing.json")

export function readSharing(home: string) {
  try {
    return (JSON.parse(readFileSync(file(home), "utf8")) as { enabled?: unknown }).enabled === true
  } catch {
    return false
  }
}

export function writeSharing(home: string, enabled: boolean) {
  mkdirSync(home, { recursive: true })
  const temporary = `${file(home)}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ enabled }, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, file(home))
}
