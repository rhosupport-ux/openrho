// The link scheme earlier releases registered. It is another program's name, so we give it up; a link of our own
// written that way is still read when it is handed to the app.
export const oldLinkScheme = "opencode"

/** How earlier releases began the names of the app's saved state. */
export const oldStatePrefix = "opencode."

/** The folder earlier releases kept in the app's own data folder. */
export const oldDataFolder = "opencode"

/** The name an earlier release gave what is now `name`, if ours begins with `prefix` and theirs did not. */
export function earlierName(name: string, prefix: string) {
  if (prefix === oldStatePrefix || !name.startsWith(prefix)) return

  return oldStatePrefix + name.slice(prefix.length)
}
