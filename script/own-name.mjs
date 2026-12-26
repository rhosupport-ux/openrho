#!/usr/bin/env node
// OpenRho's own name (line 45). Run from the repository root on any head; the same head gives the same result.
//   node script/own-name.mjs          renames text and paths
//   node script/own-name.mjs --check  lists what still carries OpenCode's name outside the list below, exit 1 if any
import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"

const NAME = /opencode/i

// What may carry it, whole files. Each with why.
const KEPT_FILES = [
  [/(^|\/)(LICENSE|NOTICE)[^/]*$/, "MIT asks that the copyright line stays"],
  [/(^|\/)legacy-name(\.test)?\.ts$/, "reads what an earlier release wrote, under the name it wrote it"],
  [/^packages\/core\/src\/models-dev\/snapshot\.txt$/, "the public model catalog, as published"],
  [/^patches\/@brendonovich%2Fvite-plugin-opencode/, "patch of an outside package, named after it"],
  [/^bun\.lock$/, "written by bun install, not by hand"],
  [/^script\/own-name(\.test)?\.mjs$/, "this script"],
  [/^packages\/util\/test\/fixtures\/qr\.json$/, "pictures another program drew of these very words"],
  [/^packages\/ai\/test\/fixtures\/recordings\/[\w-]+-(speech|transcription)\//, "recorded voices that say the name aloud"],
]

// Tests that hold the name, or one of its addresses, out of what we ship: they say what must not come back. Only the
// code they name is renamed in them.
const GUARD_FILES = [
  /^tools\/(no-upstream-[\w-]+|no-third-party-catalog|release-no-upstream)(\.test)?\.mjs$/,
  /^tools\/(openrho-sidecar-name|public-root-clean)\.test\.mjs$/,
  // These say what the recorded voices say.
  /^packages\/ai\/test\/provider\/([\w-]+-)?(speech|transcription)(\.recorded\.test|-recording)\.ts$/,
  /^packages\/app\/src\/openrho\/(brand|feedback-links|shipped-links|upsell-links|visible-brand)\.test\.ts$/,
  /^packages\/app\/src\/providers\/catalog\/order\.test\.ts$/,
  /^packages\/cli\/test\/(schema-urls|updater-install|upgrade)\.test\.ts$/,
  /^packages\/(ai|core)\/test\/(hard-fork|models-list|oauth-page|report-skill)\.test\.ts$/,
  /^packages\/desktop\/(script\/update-config|electron-builder\.config)\.test\.ts$/,
  // It writes what an earlier release left on the computer.
  /^packages\/desktop\/src\/main\/storage\/carry\.test\.ts$/,
  /^packages\/gui-plugins\/src\/(ssh\/bootstrap|wsl\/runtime)\.test\.ts$/,
  /^packages\/server\/test\/(cors|request-site)\.test\.ts$/,
  /^packages\/tui\/test\/(hard-fork-links|own-doors)\.test\.ts$/,
]
const GUARD_CODE = /@opencode(?=\\?\/)|OPENCODE_\w+|(?<=theme\\?\/assets\\?\/)opencode/g

// Where the name is a path on the person's disk that belongs to their own OpenCode: the import of it reads there.
// Only the quoted names stay; the package imports beside them are renamed like all others.
const THEIR_FILES = /^packages\/core\/(src|test)\/config[\/-]found(\.test)?\.ts$/
const THEIR_NAMES = /(["'`])(opencode(\.jsonc?)?|From OpenCode)\1|\bfrom: ?"opencode"/g

// What may carry it, inside a line.
const KEPT_WORDS = [
  // The licence's credit, in the About page, the read-me and the Linux package.
  /OpenCode(?= by Anomaly Innovations)/g,
  // The key the public model catalog has for a model's package, as published.
  /\bopencodeai\b/g,
  // The package of the outside model service, which the refusal looks for.
  /(?<=\/providers\/)opencode(?![\w./-])/g,
  // Known to the phone apps people have: what a notification is locked with, and how a computer is named in a link.
  /OpenCode mobile notifications v2/g,
  /(?<=[`"'])opencode\|(?=\$\{)/g,
  // Where the built-in browser's sign-ins, and a chat's folder, are kept on the disk. Nobody sees them.
  /persist:opencode-browser/g,
  /\$opencode_experimental_cwd/g,
  // The outside model service's own name, for a sign-in found on this computer.
  /\bopencode: "OpenCode"/g,
  // The older name beside ours, where a list knows settings, folders and the program by both: what the guard asks about
  // before an agent changes it, and whose skill it is.
  /\bopencode(?=\|rho\|openrho\b)|(?<=\brho\|openrho\|)opencode\b/g,
  /(?<="openrho-cli", )"opencode"/g,
  // The import of their own program, which says truly whose it is.
  /openrho\.keys\.found\.opencode[\w.]*"?:?.*/g,
  /openrho\.keys\.found\.opencode[\w.]*/g,
  // Outside packages used unmodified, under the names they are published by.
  /@opencode\/pty(-(darwin|linux|win32)-[a-z0-9-]+)?(?![\w-])/g,
  // The terminal helper of the first of these: its packages by system, its file, and the one setting it reads.
  /@opencode\/pty-(?=\$\{)/g,
  /opencode-pty(?<=\/bin\/\$\{[^}\n]{0,200})/g,
  /OPENCODE_PTY_SOCKET_DIR/g,
  /@brendonovich\/vite-plugin-opencode/g,
  /patches\/@brendonovich%2Fvite-plugin-opencode[^"]*/g,
  // The names that package answers to: its module, its element tags and what it sets on the page. Dev only.
  /vite[-_]opencode[-_]picker|data-opencode-picker|opencodePickerUi/g,
  /opencode-gitlab-auth|opencode-poe-auth/g,
  // The value that says a found sign-in came from their program; the words shown are chosen by it.
  /(?<=\bfrom(?:: | === | !== ))"opencode"/g,
  /"opencode"(?= ?[|,] ?"env")/g,
  // Signed or spoken between two programs, or the name of words a person typed and did not send. Nobody sees them,
  // and under a new name a paired phone is thrown out, an older computer is not understood, or the words are gone.
  /x-opencode-[a-z-]+/gi,
  /(?<![\w.-])opencode:(?=\$\{)/g,
  // The same, where a comment tells it.
  /(?<=\buser(?: name is always)? )`opencode`/g,
  /(?<=\b(?:btoa|Buffer\.from)\(["'`])opencode(?=:)/g,
  /opencode_session(?=_\$\{|")/g,
  /opencode-[a-z-]+-v\d+/g,
  /opencode-link(-v\d+|\/\d+)/g,
  /opencode-drafts/g,
  /(?<=\busername: )"opencode"/g,
  /(?<=\bbasic_auth\()"opencode"/g,
  // The ids of an outside model service, as the public catalog publishes them: saved sign-ins and chosen models
  // name them.
  /(?<![\w-])opencode-go(?![\w-])/g,
  /(?<=\b(?:providerID|integrationID|provider\.id)\s*(?::|===|!==|\?\?)\s*)"opencode"/g,
  /(?<=(?:Provider|Integration)\.ID\.make\()"opencode"/g,
  // The same id in an organization's policy, before the organization it is for.
  /(?<=["'`])opencode(?=#)/g,
  // The same id in code: under our name it would read as ours.
  /(?<=\bProvider\.ID\.)opencode\b/g,
  /\bopencode(?=: schema\.make\("opencode"\))/g,
]

// Not renamed into an address that does not exist: each is decided by hand, and --check lists it.
const ADDRESS = /(?<![\w-])\.?(?:[\w-]+\.)*(?:opencode|opncd)\.ai\b/g
const LISTED = [ADDRESS]
// The refusal of their servers: the one place in the product that knows an address of theirs.
const REFUSAL = "packages/core/src/models-dev.ts"

// In tests, their data and notes an address is only an example. The same length, for the recorded screens.
const EXAMPLES =
  /(^|\/)(test|tests|e2e|perf|lab|mocks|parity|fixtures?|component-tests|specs)\/|\.(test|spec|lab|fixture)\.|^(?!.*\/src\/).*\.md$/

// Their services are not ours, so they do not get our name. The same length again.
const SERVICE = /\bOpenCode(?= (Zen|Go|Console|Black)\b)/g
// A line that names both means two programs.
const BOTH = /^.*\bOpenRho\b.*$/gm
const THEIRS = /\bOpenCode\b(?! by Anomaly)(?![.(]\w)/g

const REPOSITORY = [/(?<=github\.com[/:])anomalyco\/opencode/g, /\banomalyco\/opencode\b/g]

// Their account may be named for these, and nothing else: outside packages we use unmodified, where they are published.
const OUTSIDE = [
  "opentui", // draws the terminal app
  "psychoscript", // the language of Code Mode
  "tree-sitter-vue", // colours of Vue files: carried with the apps, its source named in the Rust client's record
  "tree-sitter-clojure", // the same for Clojure
  "models.dev", // the public model catalog
  "strobe", // times our own builds, never shipped
  "ghostty-web", // the terminal in the app: a fork of theirs. Ours comes after 2.6.0, because the terminal must be walked again
]
const ACCOUNT = new RegExp(`\\banomalyco/(?!(?:${OUTSIDE.join("|").replaceAll(".", "\\.")})(?![\\w-]))[\\w-]+|\\banoma\\.ly\\b`)

// Where a quoted "opencode" is that service's provider id.
const PROVIDER_FILES =
  /^packages\/(app\/e2e\/|app\/src\/providers\/|app\/src\/composer\/model-label|app\/src\/runtime\/server\/global-sync\/utils\.test|tui\/(src|test)\/(context\/local|mini\/footer\.(command|view)|util\/connected-provider|component\/dialog-model\.test)|cli\/test\/auth-login-choices|core\/test\/(generate|config\/policy|plugin\/verbosity)\.test|schema\/src\/provider\.ts|core\/src\/(model\.ts|rho\/this-computer\.ts|database\/migration\/20260805200742)|cli\/src\/commands\/handlers\/auth\/)/
const PROVIDER_NAME = /(["'`])opencode\1|(?<=["'`])opencode(?=:[a-z]+-)/g

const guard = (file) => GUARD_FILES.some((pattern) => pattern.test(file))

const words = (file) => [
  ...(file === REFUSAL ? [ADDRESS] : []),
  ...(THEIR_FILES.test(file) ? [THEIR_NAMES] : []),
  ...KEPT_WORDS,
  // After those: it would hide the name they look for.
  ...(PROVIDER_FILES.test(file) ? [PROVIDER_NAME] : []),
  // Last: left() lists what these hide.
  ...LISTED,
]

const cased = (word) => {
  if (word === word.toUpperCase()) return "OPENRHO"
  if (word === word.toLowerCase()) return "openrho"
  if (word[0] === "o") return "openRho"
  return word[4] === "C" ? "OpenRho" : "Openrho"
}

export function rename(source, file = "") {
  if (guard(file)) return source.replace(GUARD_CODE, (code) => code.replace(/opencode/gi, cased))
  const text = (EXAMPLES.test(file) ? source.replace(/\b(opencode|opncd)\.ai\b/g, "example.com") : source)
    .replace(SERVICE, "Upstream")
    .replace(BOTH, (line) => line.replace(THEIRS, "upstream"))
  const kept = []
  const hidden = words(file).reduce(
    (current, pattern) => current.replace(pattern, (match) => `\u0000${kept.push(match) - 1}\u0000`),
    REPOSITORY.reduce((current, pattern) => current.replace(pattern, "rhobear75/rho"), text),
  )
  return hidden
    .replace(/opencode/gi, cased)
    .replace(/\u0000(\d+)\u0000/g, (_, index) => kept[Number(index)])
}

/** The lines of one file that still carry the name where nothing allows it. */
export function left(text, file = "") {
  if (guard(file)) return []
  return text.split("\n").flatMap((line, index) => {
    // What LISTED keeps is not excused here.
    const rest = words(file)
      .filter((pattern) => file === REFUSAL || !LISTED.includes(pattern))
      .reduce((current, pattern) => current.replace(pattern, ""), line)
    return NAME.test(rest) || /opncd\.ai/.test(rest) || (!EXAMPLES.test(file) && ACCOUNT.test(line)) ? [{ line: index + 1, text: rest.trim().slice(0, 160) }] : []
  })
}

// A line that builds a name on the person's disk. Renamed, it looks somewhere empty unless the old place is read too.
const DISK =
  /(?:(?:join|resolve)\([^)]*["'`/]\.?opencode[\w.-]*|commonDir, "opencode"|["'`]\.?opencode[\w.-]*\.(?:db|settings|dat|jsonc?)["'`]|(?:\/etc|Application Support)\/opencode|"ProgramData", "opencode"|ai\.opencode\.managed)/

// Every such file, with what happens to what is already on the disk. "OPEN" is data a person would lose.
export const ON_DISK = {
  "packages/cli/src/database-path.ts": "used where it is when ours does not exist",
  "packages/core/src/project.ts": "old name read through legacy-name.ts",
  "packages/core/src/git.ts": "old name watched through legacy-name.ts; pack lock is made new",
  "packages/cli/src/services/retained-image.ts": "a copy of the running program, made new",
  "packages/core/src/persistent-pty/binary.bun.ts": "our own helper program, unpacked new",
  "packages/core/src/persistent-pty/daemon.ts": "our own helper program, unpacked new",
  "packages/core/src/shell/capture.ts": "command output kept for a short time",
  "packages/core/src/skill/discovery.ts": "a cache, fetched again",
  "packages/core/src/tool/plugin/machine.ts": "a temporary file",
  "packages/gui-plugins/src/debug/main.ts": "a new debug dump each time",
  "packages/gui-plugins/src/wsl/local.ts": "a file of the build",
  "packages/simulation/src/manifest.ts": "a test tool",
  "packages/util/src/observability/logging.ts": "a new log file",
  "packages/cli/src/commands/handlers/mcp/add.ts": "old config names read through legacy-name.ts",
  "packages/core/src/config/found.ts": "their own program's files, the import of them",
  "packages/app/src/shell/navigation/playground-kit.tsx": "a test page",
  "packages/plugin/src/gui/builtin.ts": "words in a comment; see pairing",
  "packages/app/public/oc-theme-preload.js": "browser storage, copied by persistence/carry.ts",
  "packages/app/src/runtime/i18n/language.tsx": "browser storage, copied by persistence/carry.ts",
  "packages/app/src/runtime/plugin/closed-tabs.ts": "browser storage, copied by persistence/carry.ts",
  "packages/ui/src/motion-tuning.ts": "browser storage, copied by persistence/carry.ts",
  "packages/app/src/shell/titlebar/navigation-lab.tsx": "a test page",
  "packages/gui-plugins/src/browser/history/earlier.ts": "saved state, carried over by storage/carry.ts",
  "packages/gui-plugins/src/browser/restore.ts": "saved state, carried over by storage/carry.ts",
  "packages/core/src/config/discovery.ts":
    "computer-wide settings: the earlier place is read where ours does not exist",
  "packages/core/src/plugin/plan.ts": "old folder read through legacy-name.ts",
  "packages/core/src/database/v1-migration.bun.ts": "old name read through legacy-name.ts",
  "packages/desktop/src/main/storage/keys.ts": "carried over by storage/carry.ts",
  "packages/desktop/src/main/storage/install-state.ts": "old names read through legacy-name.ts",
  "packages/desktop/src/renderer/startup/locale.ts": "saved state, carried over by storage/carry.ts",
  "packages/app/src/runtime/persistence/storage.ts":
    "saved state, carried over by storage carry (desktop) and persistence/carry.ts (browser)",
  "packages/desktop/src/main/native/logging.ts": "only the log export; the engine's data folder is not there at all",
  "packages/desktop/src/shared/ipc-transport.ts": "saved state, carried over by storage/carry.ts",
  "packages/gui-plugins/src/pairing/main.ts": "the settings file, carried over by storage/carry.ts",
  "packages/tui/src/app.tsx": "a command id; keys bound to it are rewritten by cli/src/config/migrate.ts",
  "packages/tui/src/config/keybind.ts": "keys bound to these ids are rewritten by cli/src/config/migrate.ts",
  "packages/tui/src/feature-plugins/places/desktop-rows.ts": "command ids of the terminal, nothing on the disk",
}

const PRODUCT = /^packages\/[\w-]+\/(src\/.*\.tsx?|public\/.*\.js)$/
const NOT_PRODUCT = /\/(test|tests|lab|fixtures?|stories|storybook)\/|\.(test|lab|stories|fixture)\./

// A name in the browser's own storage, a signing label, or a header.
const STORED = /(?:localStorage\.\w+\(|indexedDB\.open\(|createHmac\([^)]*|var key = )\s*["'`]opencode|["'`]x-opencode/

/** True for a file that names something on the disk and is not on the list. */
export const unlisted = (file, text) =>
  PRODUCT.test(file) &&
  !NOT_PRODUCT.test(file) &&
  !keptFile(file) &&
  !(file in ON_DISK) &&
  text.split("\n").some((line) => {
    // What the rename leaves alone cannot be lost.
    const rest = words(file).reduce((current, pattern) => current.replace(pattern, ""), line)

    return DISK.test(rest) || STORED.test(rest)
  })

export const keptFile = (file) => KEPT_FILES.some(([pattern]) => pattern.test(file))

// A licence keeps its words and still moves with the folder it stands in: what imports it looks there.
export const movesUnread = (file) => /(^|\/)(LICENSE|NOTICE)[^/]*$/.test(file)

function main() {
  const check = process.argv.includes("--check")
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((file) => file && existsSync(file) && lstatSync(file).isFile() && (!keptFile(file) || movesUnread(file)))
  const unknown = files.filter((file) => unlisted(file, readFileSync(file, "utf8")))
  if (unknown.length) throw new Error(`own-name: not in ON_DISK, say what happens to people's data: ${unknown}`)
  const open = Object.entries(ON_DISK).filter((entry) => entry[1].startsWith("OPEN"))
  for (const [file, why] of open) console.log(`own-name: ${file}: ${why}`)
  // Only a tracked file is in the way: what a run left on this machine under our name is not part of the head.
  const tracked = new Set(files)
  // Every target before the first write, so that a run that stops has changed nothing.
  const taken = check ? undefined : files.find((file) => rename(file) !== file && tracked.has(rename(file)))

  if (taken) throw new Error(`own-name: ${rename(taken)} exists already; ${taken} cannot move onto it`)
  let changed = 0
  let moved = 0
  let found = 0
  for (const file of files) {
    const bytes = movesUnread(file) ? undefined : readFileSync(file)
    const text = !bytes || bytes.includes(0) ? undefined : bytes.toString("utf8")
    if (check) {
      const lines = [
        ...(NAME.test(file) ? [{ line: 0, text: "(the file's own name)" }] : []),
        ...left(text ?? "", file),
      ]
      found += lines.length
      for (const item of lines) console.log(`${file}:${item.line}: ${item.text}`)
      continue
    }
    const next = text === undefined ? undefined : rename(text, file)
    if (next !== undefined && next !== text) {
      writeFileSync(file, next)
      changed++
    }
    const target = rename(file)
    if (target === file) continue
    mkdirSync(path.dirname(target), { recursive: true })
    renameSync(file, target)
    moved++
  }
  if (!check) return console.log(`own-name: ${changed} files rewritten, ${moved} moved`)
  console.log(`own-name: ${found} places still carry the name, ${open.length} of people's data not carried over`)
  process.exitCode = found || open.length ? 1 : 0
}

if (import.meta.url === `file://${process.argv[1]}`) main()
