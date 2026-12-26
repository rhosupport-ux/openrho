const flags = process.platform === "win32" ? [] : ["--parallel=2", "--no-isolate"]

// It stands in for the JSX runtime, which another file of the same process may have loaded already: it runs by itself.
const ALONE = "src/computers/renderer.test.ts"

const asked = process.argv.slice(2)

// The SQLite and browser-profile tests pass in milliseconds alone, but went past bun's 5 s default on a loaded runner.
const run = (args: readonly string[]) =>
  Bun.spawnSync([process.execPath, "test", "--timeout=30000", ...args], {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  }).exitCode ?? 1

process.exitCode = asked.length
  ? run([...flags, ...asked])
  : run([...flags, `--path-ignore-patterns=**/${ALONE}`]) || run([ALONE])
