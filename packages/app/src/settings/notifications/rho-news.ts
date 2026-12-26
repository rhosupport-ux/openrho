/** The first rho-orb that tells news in a bubble; the one before it only talks. */
const TELLS = "1.1.0"

const tells = (version: string | undefined) =>
  version !== undefined && version.localeCompare(TELLS, "en", { numeric: true }) >= 0

/** Whether the switch can keep what it promises, and whether it does now. */
export const rhoNews = (addon: { readonly on: boolean; readonly installed?: string; readonly version: string }) => ({
  offered: tells(addon.installed) || tells(addon.version),
  on: addon.on && tells(addon.installed),
})
