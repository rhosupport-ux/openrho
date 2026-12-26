/**
 * A folder of the engine's own: its settings, or where files put into a chat wait. The engine keeps every folder it
 * ever worked in as a project; these are no place a person starts a chat in.
 */
export const ownFolder = (directory: string) =>
  /\/\.config\/rho(\/|$)|\/rho(-\d+(-\w{6})?)?\/uploads\//i.test(directory.replaceAll("\\", "/"))
