const flags = process.platform === "win32" ? [] : ["--parallel=2", "--no-isolate"]

// The SQLite and browser-profile tests pass in milliseconds alone, but went past bun's 5 s default on a loaded runner.
const result = Bun.spawnSync([process.execPath, "test", "--timeout=30000", ...flags, ...process.argv.slice(2)], {
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})

process.exitCode = result.exitCode ?? 1
