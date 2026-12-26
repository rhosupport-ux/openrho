import { oldDataFolder, oldStatePrefix } from "../../shared/legacy-name"

export function hasExistingAppState(entries: Array<{ name: string; directory: boolean }>) {
  return entries.some((entry) => {
    if (entry.name === "openrho.settings" || entry.name === `${oldStatePrefix}settings`) return true

    if (entry.name.endsWith(".dat")) return true

    if (entry.name === "drafts.sqlite") return true

    if (/^window-state-.+\.json$/.test(entry.name)) return true

    return entry.directory && (entry.name === "openrho" || entry.name === oldDataFolder)
  })
}
