// What earlier releases, which carried OpenCode's name, left on a person's computer. It is still read. The own-name
// script (script/own-name.mjs) leaves this file alone, so every old name that must go on being read belongs here.

/** Settings files by their old names. */
export const oldConfigNames = ["opencode.json", "opencode.jsonc"] as const
/** A project's own folder by its old name. */
export const oldProjectFolder = ".opencode"

const oldPrefix = "OPENCODE_"

// What a person sets by hand. Nothing else is taken over: the other variables are how one part of the app talks to
// the next, and some of them are secrets.
const SET_BY_PEOPLE = [
  "CLAUDE_PATH",
  "CLI_CONFIG_CONTENT",
  "CONFIG",
  "CONFIG_CONTENT",
  "CONFIG_DIR",
  "CONFIG_PROJECT_DISABLE",
  "DB",
  "DISABLE_CHANNEL_DB",
  "DISABLE_CLAUDE_CODE",
  "DISABLE_CLAUDE_CODE_PROMPT",
  "DISABLE_CLAUDE_CODE_SKILLS",
  "DISABLE_FFF",
  "DISABLE_FILEWATCHER",
  "DISABLE_FREE_MODELS",
  "DISABLE_MODELS_FETCH",
  "DISABLE_PROJECT_CONFIG",
  "FILEWATCHER_DISABLE",
  "FLAGS",
  "GIT_BASH_PATH",
  "GITLAB_AUTH_CLIENT_ID",
  "LOG_LEVEL",
  "MODELS_PATH",
  "MODELS_URL",
  "PRINT_LOGS",
  "REPO_CLONE_GITHUB_BASE_URL",
  "RIPGREP_PATH",
  "TOOL_GUIDANCE",
]

// Secrets a person sets: moved, so that only the name the engine takes out of the environment again is left.
const MOVED = ["PASSWORD", "SERVER_PASSWORD"]

// Secrets an earlier engine hands to the next one. They are not taken over, and do not stay.
const DROPPED = ["PTY_HANDOFF", "SERVICE_RELEASE_KEY"]

/** Does nothing until the rename has run: `prefix` is then still the old one. */
export function adoptOldEnvironment(env: Record<string, string | undefined>, prefix: string) {
  if (prefix === oldPrefix) return

  for (const name of [...SET_BY_PEOPLE, ...MOVED]) {
    const value = env[oldPrefix + name]

    // Assigning `undefined` in process.env would store it as text.
    if (value !== undefined) env[prefix + name] ??= value
  }

  for (const name of [...MOVED, ...DROPPED]) delete env[oldPrefix + name]

  // The names, never the values, of what is set under an old name and not read.
  return Object.keys(env).filter(
    (name) => name.startsWith(oldPrefix) && !SET_BY_PEOPLE.includes(name.slice(oldPrefix.length)),
  )
}

/** Our name for a model package that saved settings or the public model catalog name under an earlier scope. */
export function currentPackage(name: string, scope: string) {
  const old = ["@opencode-ai/ai/", "@opencode/ai/"].find((prefix) => name.startsWith(prefix))

  return old === undefined ? name : scope + "ai/" + name.slice(old.length)
}

/** The skill setting for starting by itself, as skills already written name it. */
export const oldAutoinvoke = "opencode/autoinvoke"

/** The database an earlier release kept where ours is now, if `file` is one of our own default names. */
export function oldDatabase(file: string) {
  const match = /^(.*[\\/])openrho((?:-[\w.-]+)?\.db)$/.exec(file)

  return match ? `${match[1]}opencode${match[2]}` : undefined
}

/** The file inside `.git` that holds a project's id, as earlier releases and their program name it. */
export const oldProjectIdFile = "opencode"

/**
 * Our id for a command or a tool an earlier release knew as `name`, if ours begin with `prefix` and theirs did not.
 * The prefix is a name and the one sign after it: `.` for commands, `_` for tools.
 */
export function currentId(name: string, prefix: string) {
  const old = "opencode" + prefix.slice(-1)

  if (prefix === old || !name.startsWith(old)) return

  return prefix + name.slice(old.length)
}

/**
 * `name` as an earlier release wrote it, if ours begin with `prefix` and theirs did not: the other way round from
 * `currentId`. Nothing is earlier until the rename has run.
 */
export function earlierId(name: string, prefix: string) {
  const old = "opencode" + prefix.slice(-1)

  if (prefix === old || !name.startsWith(prefix)) return

  return old + name.slice(prefix.length)
}

/** A script saved by an earlier release, calling its own tools at `namespace`, where they are now. */
export function currentScript(code: string, namespace: string) {
  return code.replace(/\btools(\??\.)opencode(?=\s*\??\.)/g, (_, dot: string) => `tools${dot}${namespace}`)
}

/** Where an earlier release kept what is now at `ours`: the computer-wide folder, or the managed profile. */
export function earlierPlace(ours: string) {
  return ours.replace(/openrho(?=$|\.managed\.plist$)/, "opencode")
}
