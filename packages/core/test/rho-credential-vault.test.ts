/**
 * The cloud session token lives in the operating system's own credential store, never in a file this program
 * writes. The store is reached through the platform's command (Keychain `security`, libsecret `secret-tool`, DPAPI
 * through PowerShell) with the secret on stdin, never in an argument; when there is no store, it says so and stores
 * nothing.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VaultUnavailable, systemVault, vaultProblem, type RunCommand } from "../src/rho/credential-vault.js";

const root = mkdtempSync(join(tmpdir(), "rho-vault-"));
after(() => rmSync(root, { recursive: true, force: true }));
const SECRET = "rbs_test_session_token_value_0123456789";
const ACCOUNT = "https://api.rhobear.ai";

interface Call { command: string; args: string[]; stdin: string; env?: Record<string, string> }
function recorder(answer: (call: Call) => { code: number; stdout?: string; stderr?: string } | "missing"): { run: RunCommand; calls: Call[] } {
  const calls: Call[] = [];
  const run: RunCommand = async (command, args, stdin = "", env) => {
    const call: Call = { command, args, stdin, ...(env ? { env } : {}) };
    calls.push(call);
    const result = answer(call);
    if (result === "missing") throw Object.assign(new Error(`spawn ${command} ENOENT`), { code: "ENOENT" });
    return { code: result.code, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  return { run, calls };
}
const noSecretInArguments = (calls: Call[]): void => {
  for (const call of calls) assert.ok(!call.args.join(" ").includes(SECRET), `${call.command} was given the secret as an argument`);
};

test("linux: libsecret through secret-tool, the secret on stdin and never in the arguments", async () => {
  const stored = new Map<string, string>();
  const { run, calls } = recorder((call) => {
    const account = call.args[call.args.indexOf("account") + 1]!;
    if (call.args[0] === "store") { stored.set(account, call.stdin); return { code: 0 }; }
    if (call.args[0] === "lookup") return stored.has(account) ? { code: 0, stdout: stored.get(account)! } : { code: 1 };
    if (call.args[0] === "search") return stored.has(account) ? { code: 0, stdout: "[1]\nlabel = RHO cloud session\n" } : { code: 0 };
    if (call.args[0] === "clear") { stored.delete(account); return { code: 0 }; }
    return { code: 2 };
  });
  const vault = systemVault({ platform: "linux", run, home: root });
  await vault.set(ACCOUNT, SECRET);
  assert.equal(await vault.get(ACCOUNT), SECRET);
  assert.equal(calls.find((c) => c.args[0] === "store")!.stdin.trim(), SECRET);
  // secret-tool exits 1 with no output both for a missing entry and for a failed unlock, so on Linux a silent miss is
  // not a confirmed absence: it is reported, not returned as null. (The macOS case below keeps the confirmed null.)
  await assert.rejects(vault.get("https://elsewhere.example"), VaultUnavailable, "a Linux silent miss is not a confirmed absence");
  await vault.delete(ACCOUNT);
  await assert.rejects(vault.get(ACCOUNT), VaultUnavailable);
  noSecretInArguments(calls);
});

test("probe confirms a Linux absence only when search lists nothing; a listed item is present even when unreadable", async () => {
  // secret-tool exits 1 with no output for a missing entry AND for a locked entry whose secret cannot be read, so a
  // silent miss is not an absence. Only `search` tells them apart: it lists matching items (locked or not) without
  // unlocking and prints a secret only for the items the store could read (libsecret loads secrets for unlocked items
  // only). Nothing listed is a confirmed absence; an item listed is present even when its secret cannot be read.
  const store = new Map<string, string>();
  let locked = false;
  const { run, calls } = recorder((call) => {
    const account = call.args[call.args.indexOf("account") + 1] ?? "";
    if (call.args[0] === "lookup") {
      if (locked) return { code: 1, stdout: "", stderr: "" }; // a locked collection: a silent miss
      return store.has(account) ? { code: 0, stdout: store.get(account)! } : { code: 1, stdout: "", stderr: "" };
    }
    if (call.args[0] === "search") {
      if (!store.has(account)) return { code: 0, stdout: "", stderr: "" }; // nothing listed: confirmed absent
      return { code: 0, stdout: `[1]\nlabel = RHO cloud session\n${locked ? "" : `secret = ${store.get(account)}\n`}` };
    }
    if (call.args[0] === "clear") { if (locked) return { code: 1, stdout: "", stderr: "" }; store.delete(account); return { code: 0 }; }
    return { code: 2 };
  });
  const vault = systemVault({ platform: "linux", run, home: root });

  assert.equal(await vault.probe(ACCOUNT), null, "no item listed is a confirmed absence");
  store.set(ACCOUNT, SECRET);
  assert.equal(await vault.probe(ACCOUNT), SECRET, "a readable token is returned so it can be revoked before it is deleted");
  locked = true;
  await assert.rejects(vault.probe(ACCOUNT), VaultUnavailable, "an item listed but unreadable is present, not absent");
  assert.ok(calls.some((c) => c.args[0] === "search" && !c.args.includes("--unlock")), "search is asked without --unlock: it must not unlock");
  // A store that cannot answer at all is not an absence either: an explicit lock diagnostic, and a search that fails.
  const explicit = systemVault({ platform: "linux", run: recorder(() => ({ code: 1, stderr: "secret-tool: The collection is locked" })).run, home: root });
  await assert.rejects(explicit.probe(ACCOUNT), VaultUnavailable, "an explicit lock diagnostic is not an absence");
  const unsearchable = systemVault({
    platform: "linux", home: root,
    run: recorder((call) => call.args[0] === "search" ? { code: 1, stderr: "secret-tool: Could not connect: No such file or directory" } : { code: 1 }).run,
  });
  await assert.rejects(unsearchable.probe(ACCOUNT), VaultUnavailable, "a search that cannot answer is not an absence");
});

test("a Linux delete is confirmed by search, not by a silent clear that removed nothing", async () => {
  // clear exits 1 with no output when it removed nothing (an absent entry, or a locked one it could not delete), so
  // its exit code is not proof: only search listing nothing is.
  const { run } = recorder((call) => {
    if (call.args[0] === "clear") return { code: 1, stdout: "", stderr: "" }; // removed nothing, silently
    if (call.args[0] === "search") return { code: 0, stdout: "[1]\nlabel = RHO cloud session\n" }; // the item is still there
    return { code: 1, stdout: "", stderr: "" };
  });
  await assert.rejects(systemVault({ platform: "linux", run, home: root }).delete(ACCOUNT), /still there/, "a clear that removed nothing is not a delete");
});

test("macos: the Keychain through security -i, the secret on stdin and never in the arguments", async () => {
  const stored = new Map<string, string>();
  const { run, calls } = recorder((call) => {
    if (call.args[0] === "-i") {
      const line = call.stdin.trim();
      const account = /-a "([^"]+)"/.exec(line)?.[1] ?? "";
      if (line.startsWith("add-generic-password")) { stored.set(account, /-w "([^"]+)"/.exec(line)![1]!); return { code: 0 }; }
      if (line.startsWith("delete-generic-password")) { stored.delete(account); return { code: 0 }; }
    }
    if (call.args[0] === "find-generic-password") {
      const account = call.args[call.args.indexOf("-a") + 1]!;
      return stored.has(account) ? { code: 0, stdout: `${stored.get(account)}\n` } : { code: 44, stderr: "The specified item could not be found in the keychain." };
    }
    return { code: 2 };
  });
  const vault = systemVault({ platform: "darwin", run, home: root });
  await vault.set(ACCOUNT, SECRET);
  assert.equal(await vault.get(ACCOUNT), SECRET);
  assert.equal(await vault.get("https://elsewhere.example"), null);
  await vault.delete(ACCOUNT);
  assert.equal(await vault.get(ACCOUNT), null);
  noSecretInArguments(calls);
});

test("a secret that could change what the store is told is refused before anything runs", async () => {
  const { run, calls } = recorder(() => ({ code: 0 }));
  const vault = systemVault({ platform: "darwin", run, home: root });
  for (const bad of ['tok"en', "tok en", "tok\nen", "", "x".repeat(5000), "tok;en"]) await assert.rejects(vault.set(ACCOUNT, bad), /not a valid session token/, JSON.stringify(bad));
  assert.equal(calls.length, 0);
});

test("with no store, or one that cannot be reached, it says so and stores nothing", async () => {
  for (const platform of ["linux", "darwin"] as const) {
    const missing = systemVault({ platform, run: recorder(() => "missing").run, home: root });
    await assert.rejects(missing.set(ACCOUNT, SECRET), VaultUnavailable);
    await assert.rejects(missing.get(ACCOUNT), VaultUnavailable);
    assert.equal(await missing.available(), "missing-tool");
  }
  const noBus = recorder(() => ({ code: 1, stderr: "secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY" }));
  const headless = systemVault({ platform: "linux", run: noBus.run, home: root });
  await assert.rejects(headless.set(ACCOUNT, SECRET), VaultUnavailable);
  assert.equal(await headless.available(), "no-bus");
  const unknown = systemVault({ platform: "freebsd" as NodeJS.Platform, run: recorder(() => ({ code: 0 })).run, home: root });
  assert.equal(await unknown.available(), "other");
  await assert.rejects(unknown.set(ACCOUNT, SECRET), VaultUnavailable);
});

test("Linux without a D-Bus session refuses sign-in storage before a token can be written", async () => {
  const { run, calls } = recorder(() => ({ code: 1, stderr: "Cannot autolaunch D-Bus without X11 $DISPLAY" }));
  const vault = systemVault({ platform: "linux", run, home: root });
  assert.equal(await vault.available(), "no-bus");
  assert.ok(calls.every((call) => call.args[0] !== "store"), "availability did not try to write a token into a headless session");
  await assert.rejects(vault.set(ACCOUNT, SECRET), VaultUnavailable);
  noSecretInArguments(calls);
});

test("Linux Secret Service present but locked is unusable, and its diagnostic is not exposed", async () => {
  const { run, calls } = recorder((call) => call.args[0] === "lookup"
    ? { code: 1, stderr: "The collection is locked" }
    : { code: 1, stderr: "The collection is locked" });
  const vault = systemVault({ platform: "linux", run, home: root });
  assert.equal(await vault.available(), "locked");
  assert.ok(calls.every((call) => call.args[0] !== "store"), "a locked store is refused before a sign-in write");
  await assert.rejects(vault.set(ACCOUNT, SECRET), VaultUnavailable);
  noSecretInArguments(calls);
});

test("linux for real: the secret reaches the tool on stdin through an actual process", { skip: process.platform === "win32" ? "needs sh" : false }, async () => {
  const bin = join(root, "bin");
  const data = join(root, "shim-data");
  mkdirSync(bin); mkdirSync(data);
  writeFileSync(join(bin, "secret-tool"), `#!/bin/sh
case "$1" in
  store) cat > "${data}/secret"; echo "$*" > "${data}/argv";;
  lookup) [ -f "${data}/secret" ] && cat "${data}/secret" || exit 1;;
  clear) rm -f "${data}/secret";;
esac
`);
  chmodSync(join(bin, "secret-tool"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${bin}:${before}`;
  try {
    const vault = systemVault({ platform: "linux", home: root });
    await vault.set(ACCOUNT, SECRET);
    assert.equal(readFileSync(join(data, "secret"), "utf8").trim(), SECRET);
    assert.ok(!readFileSync(join(data, "argv"), "utf8").includes(SECRET), "not in the process's arguments");
    assert.equal(await vault.get(ACCOUNT), SECRET);
    await vault.delete(ACCOUNT);
    assert.equal(existsSync(join(data, "secret")), false);
  } finally { process.env.PATH = before!; }
});

test("windows: DPAPI through PowerShell, the secret on stdin; only the OS-protected blob is on disk", async () => {
  const blobs = new Map<string, string>();
  const { run, calls } = recorder((call) => {
    const script = call.args.join(" ");
    const file = /--file=(\S+)|"([^"]*cloud-[^"]*\.dpapi)"/.exec(script)?.[0] ?? "";
    void file;
    if (call.stdin) { blobs.set("blob", Buffer.from(`protected(${call.stdin.trim()})`).toString("base64")); return { code: 0 }; }
    if (script.includes("Unprotect")) return blobs.has("blob") ? { code: 0, stdout: `${SECRET}\r\n` } : { code: 3 };
    return { code: 0 };
  });
  const vault = systemVault({ platform: "win32", run, home: root });
  await vault.set(ACCOUNT, SECRET);
  assert.equal(await vault.get(ACCOUNT), SECRET);
  noSecretInArguments(calls);
  assert.ok(calls.every((c) => /powershell|pwsh/i.test(c.command)));
  assert.ok(calls.some((c) => c.args.join(" ").includes("ProtectedData")), "the OS protects it for this user");
});

test("a delete that did not delete is an error, not a success: the secret is read back", async () => {
  const stubborn = recorder((call) => {
    if (call.args[0] === "clear") return { code: 1, stderr: "secret-tool: Cannot autolaunch D-Bus" };
    if (call.args[0] === "lookup") return { code: 0, stdout: SECRET };
    return { code: 0 };
  });
  await assert.rejects(systemVault({ platform: "linux", run: stubborn.run, home: root }).delete("acct"), VaultUnavailable);
  const lying = recorder((call) => call.args[0] === "search"
    ? { code: 0, stdout: `[1]\nlabel = RHO cloud session\nsecret = ${SECRET}\n` } // still listed after the clear
    : call.args[0] === "lookup" ? { code: 0, stdout: SECRET } : { code: 0 });
  await assert.rejects(systemVault({ platform: "linux", run: lying.run, home: root }).delete("acct"), /still there/);
  const mac = recorder((call) => (call.args[0] === "find-generic-password" ? { code: 0, stdout: `${SECRET}\n` } : { code: 0 }));
  await assert.rejects(systemVault({ platform: "darwin", run: mac.run, home: root }).delete("acct"), /still there/);
  const win = recorder((call) => (call.args.join(" ").includes("Unprotect") ? { code: 0, stdout: SECRET } : { code: 0 }));
  await assert.rejects(systemVault({ platform: "win32", run: win.run, home: root }).delete("acct"), /still there/);
});

test("available() proves the store can be written, not only read", async () => {
  const readOnly = recorder((call) => (call.args[0] === "lookup" ? { code: 1 } : { code: 1, stderr: "secret-tool: collection is locked" }));
  assert.equal(await systemVault({ platform: "linux", run: readOnly.run, home: root }).available(), "locked");
  const stored = new Map<string, string>();
  const working = recorder((call) => {
    const account = call.args[call.args.indexOf("account") + 1]!;
    if (call.args[0] === "store") { stored.set(account, call.stdin); return { code: 0 }; }
    if (call.args[0] === "lookup") return stored.has(account) ? { code: 0, stdout: stored.get(account)! } : { code: 1 };
    if (call.args[0] === "search") return stored.has(account) ? { code: 0, stdout: "[1]\nlabel = RHO cloud session\n" } : { code: 0 };
    if (call.args[0] === "clear") { stored.delete(account); return { code: 0 }; }
    return { code: 2 };
  });
  assert.equal(await systemVault({ platform: "linux", run: working.run, home: root }).available(), null, "a usable store has no reason");
  assert.equal(stored.size, 0, "the probe leaves nothing behind");
});

test("available() says which kind of problem it is, so advice can match it: missing tool, no bus, locked, other", async () => {
  const linux = (run: RunCommand) => systemVault({ platform: "linux", run, home: root });
  assert.equal(await linux(recorder(() => "missing").run).available(), "missing-tool");
  assert.equal(await linux(recorder(() => ({ code: 1, stderr: "Cannot autolaunch D-Bus without X11 $DISPLAY" })).run).available(), "no-bus");
  assert.equal(await linux(recorder(() => ({ code: 1, stderr: "secret-tool: Cannot connect to the D-Bus session bus" })).run).available(), "no-bus");
  assert.equal(await linux(recorder(() => ({ code: 1, stderr: "The collection is locked" })).run).available(), "locked");
  assert.equal(await linux(recorder(() => ({ code: 1, stderr: "some other failure" })).run).available(), "other");
  // The reason is a small closed set: the backend's own words never travel with it.
  const sentinel = recorder(() => ({ code: 1, stderr: "The collection is locked: token rbs_sentinel_0123456789abcdef" }));
  const reason = await linux(sentinel.run).available();
  assert.equal(reason, "locked");
  assert.ok(!String(reason).includes("sentinel"), "the backend's diagnostic is classified, never echoed");
});

test("linux: only the documented secret-tool diagnostics are recognized, and a D-Bus service error is not a missing bus", async () => {
  const linux = (stderr: string) => systemVault({ platform: "linux", run: recorder(() => ({ code: 1, stderr })).run, home: root });
  // locked: a locked collection or an unlock that failed, in libsecret's own documented wording.
  assert.equal(await linux("secret-tool: Cannot create an item in a locked collection").available(), "locked");
  assert.equal(await linux("secret-tool: Cannot get secret of a locked object").available(), "locked");
  assert.equal(await linux("secret-tool: Failed to unlock the secret item").available(), "locked");
  // no-bus: a concrete missing bus or socket, not any mention of D-Bus.
  assert.equal(await linux("secret-tool: Could not connect: No such file or directory").available(), "no-bus");
  assert.equal(await linux("secret-tool: Failed to connect to the D-Bus session bus").available(), "no-bus");
  assert.equal(await linux("secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY").available(), "no-bus");
  // a D-Bus error that a service or a method is unavailable is not proof the bus is absent: it stays "other".
  assert.equal(await linux("secret-tool: GDBus.Error:org.freedesktop.DBus.Error.ServiceUnknown: The name org.freedesktop.secrets was not provided by any .service files").available(), "other");
  assert.equal(await linux("secret-tool: GDBus.Error:org.freedesktop.DBus.Error.UnknownMethod: No such method").available(), "other");
  // A method error that merely names "Unlock" is not lock evidence either: only an explicit lock wording is "locked".
  assert.equal(await linux("secret-tool: GDBus.Error:org.freedesktop.DBus.Error.UnknownMethod: No such method 'Unlock'").available(), "other");
  // anything else ambiguous stays "other".
  assert.equal(await linux("secret-tool: No such secret collection at path: /org/freedesktop/secrets/collection/login").available(), "other");
  assert.equal(await linux("some other failure").available(), "other");
});

test("linux: the store command runs under LC_ALL=C so its diagnostics are the English forms matched here", async () => {
  const { run, calls } = recorder(() => ({ code: 1 }));
  await systemVault({ platform: "linux", run, home: root }).available();
  assert.ok(calls.length > 0);
  assert.ok(calls.every((call) => call.env?.LC_ALL === "C"), "every secret-tool call is made under LC_ALL=C");
  // The other platforms do not need the C locale: the Linux classifier is the only one reading the diagnostic.
  const mac = recorder(() => ({ code: 44 }));
  await systemVault({ platform: "darwin", run: mac.run, home: root }).available();
  assert.ok(mac.calls.every((call) => call.env === undefined));
});

test("linux: a secret-tool that never answers is 'other', not proof the keyring is locked", async () => {
  // The 15 s deadline covers service activation, search, IPC and the write, so a timeout alone does not say why the
  // store stopped answering (a hung provider or a slow bus can outlast it): it is not lock evidence.
  const run: RunCommand = async () => { throw new VaultUnavailable("secret-tool did not answer"); };
  assert.equal(await systemVault({ platform: "linux", run, home: root }).available(), "other");
});

test("a backend's own diagnostics are never part of what the store reports: a bearer in stderr stays out of every message", async () => {
  const BEARER = "rbs_sentinel_bearer_0123456789abcdef";
  for (const platform of ["linux", "darwin", "win32"] as const) {
    const { run } = recorder(() => ({ code: 5, stderr: `failed: Authorization: Bearer ${BEARER}` }));
    const vault = systemVault({ platform, run, home: root });
    for (const act of [() => vault.set(ACCOUNT, SECRET), () => vault.get(ACCOUNT), () => vault.delete(ACCOUNT)]) {
      const error = await act().then(() => null, (e: unknown) => e as Error);
      assert.ok(error, `${platform}: the failing backend is an error`);
      assert.ok(!error.message.includes(BEARER), `${platform}: the backend's stderr reached the message: ${error.message}`);
      assert.ok(!JSON.stringify({ message: error.message }).includes(BEARER));
    }
  }
});

/** A Windows store whose PowerShell really writes and reads the protected files, and counts how often it is started. */
function windowsStore(home: string, options: { fail?: () => boolean } = {}) {
  let reads = 0;
  const run: RunCommand = async (_command, args, stdin = "") => {
    const script = args.join(" ");
    const file = /'([^']*cloud-[^']*\.dpapi)'/.exec(script)![1]!;
    if (script.includes("::Protect")) {
      writeFileSync(file, `${Math.random()}:${Buffer.from(stdin).toString("base64")}`);
      return { code: 0, stdout: "", stderr: "" };
    }
    if (script.includes("Unprotect")) {
      reads++;
      if (options.fail?.()) throw new VaultUnavailable("powershell.exe did not answer");
      if (!existsSync(file)) return { code: 3, stdout: "", stderr: "" };
      return { code: 0, stdout: Buffer.from(readFileSync(file, "utf8").split(":")[1]!, "base64").toString(), stderr: "" };
    }
    rmSync(file, { force: true });
    return { code: 0, stdout: "", stderr: "" };
  };
  return { vault: systemVault({ platform: "win32", run, home }), other: systemVault({ platform: "win32", run, home }), reads: () => reads };
}

test("windows: available() starts PowerShell once: five starts in a row outlasted the minute a sign-in has", async () => {
  const home = join(root, "win-available", "new");
  let code = 0;
  const { run, calls } = recorder(() => ({ code, stderr: "refused" }));
  const vault = systemVault({ platform: "win32", run, home });
  assert.equal(await vault.available(), null);
  assert.equal(calls.length, 1);
  const script = calls[0]!.args.join(" ");
  assert.ok(script.includes("::Protect") && script.includes("::Unprotect") && script.includes("Remove-Item"), "it writes, reads back and removes");
  assert.ok(calls[0]!.stdin.length > 0 && !script.includes(calls[0]!.stdin), "the throwaway secret is on stdin");
  assert.ok(existsSync(home), "the folder is there before the first sign-in writes to it");
  code = 4;
  assert.equal(await vault.available(), "other");
  assert.equal(await systemVault({ platform: "win32", run: recorder(() => "missing").run, home }).available(), "missing-tool");
});

test("windows: an unchanged secret is opened by PowerShell once, however many screens ask for it", async () => {
  const home = mkdtempSync(join(root, "win-once-"));
  const store = windowsStore(home);
  await store.vault.set(ACCOUNT, SECRET);
  const afterSet = store.reads();
  assert.deepEqual(await Promise.all([store.vault.get(ACCOUNT), store.vault.get(ACCOUNT), store.vault.probe(ACCOUNT)]), [SECRET, SECRET, SECRET]);
  assert.equal(store.reads(), afterSet, "the read-back after storing it already opened it");
  assert.equal(await store.other.get(ACCOUNT), SECRET);
  assert.equal(store.reads(), afterSet + 1, "another process opens it once itself");
});

test("windows: a secret another process replaced or removed is never answered from memory", async () => {
  const home = mkdtempSync(join(root, "win-other-"));
  const store = windowsStore(home);
  await store.vault.set(ACCOUNT, SECRET);
  await store.other.set(ACCOUNT, `${SECRET}-new`);
  assert.equal(await store.vault.get(ACCOUNT), `${SECRET}-new`);
  await store.other.delete(ACCOUNT);
  assert.equal(await store.vault.get(ACCOUNT), null);
});

test("windows: a read that did not answer is tried again by the next caller", async () => {
  const home = mkdtempSync(join(root, "win-slow-"));
  let slow = false;
  const store = windowsStore(home, { fail: () => slow });
  await store.vault.set(ACCOUNT, SECRET);
  slow = true;
  await assert.rejects(store.other.get(ACCOUNT), VaultUnavailable);
  slow = false;
  assert.equal(await store.other.get(ACCOUNT), SECRET);
});

/** Stands in for Windows' own protection: reversible, and not the secret itself. */
const flip = (bytes: Uint8Array) => bytes.map((byte) => byte ^ 0x5a);

test("windows: with the direct call no other program is started, and nothing readable is written", async () => {
  const home = join(root, "win-direct", "new");
  const { run, calls } = recorder(() => "missing");
  const vault = systemVault({ platform: "win32", run, home, dpapi: { protect: flip, unprotect: flip } });
  assert.equal(await vault.available(), null);
  assert.deepEqual(readdirSync(home), [], "the throwaway secret is gone again");
  await vault.set(ACCOUNT, SECRET);
  assert.equal(await vault.get(ACCOUNT), SECRET);
  const [name] = readdirSync(home);
  const blob = readFileSync(join(home, name!), "utf8");
  assert.ok(!blob.includes(SECRET) && !Buffer.from(blob, "base64").toString("utf8").includes(SECRET));
  assert.equal(await vault.get("https://elsewhere.example"), null, "a missing file is a confirmed absence");
  await vault.delete(ACCOUNT);
  assert.equal(await vault.probe(ACCOUNT), null);
  assert.equal(calls.length, 0);
});

test("windows: a refusal of the direct call is reported and leaves nothing behind", async () => {
  const home = join(root, "win-direct", "refused");
  const refuse = () => { throw new Error(`refused ${SECRET}`); };
  const vault = systemVault({ platform: "win32", home, dpapi: { protect: refuse, unprotect: refuse } });
  assert.equal(await vault.available(), "other");
  const error = await vault.set(ACCOUNT, SECRET).then(() => null, (e: unknown) => e as Error);
  assert.ok(error instanceof VaultUnavailable && !error.message.includes(SECRET));
  assert.deepEqual(readdirSync(home), []);
});

test("a computer that cannot keep a sign-in says what to do about it", () => {
  assert.match(vaultProblem("missing-tool", "linux"), /Install libsecret-tools/);
  assert.match(vaultProblem("no-bus", "linux"), /GNOME Keyring or KWallet/);
  assert.match(vaultProblem("other", "linux"), /GNOME Keyring or KWallet/);
  assert.match(vaultProblem("locked", "linux"), /Unlock it/);
  for (const platform of ["win32", "darwin"] as const) assert.doesNotMatch(vaultProblem("other", platform), /Install/);
})

test("linux: with no secret-tool on the computer, the one beside the engine is used with its own library", async () => {
  const beside = join(root, "engine");
  mkdirSync(join(beside, "linux-secret"), { recursive: true });
  writeFileSync(join(beside, "linux-secret", "secret-tool"), "");
  const own = join(beside, "linux-secret", "secret-tool");
  const stored = new Map<string, string>();
  const { run, calls } = recorder((call) => {
    if (call.command !== own) return "missing";
    const account = call.args[call.args.indexOf("account") + 1]!;
    if (call.args[0] === "store") { stored.set(account, call.stdin); return { code: 0 }; }
    return { code: 0, stdout: stored.get(account)! };
  });
  const vault = systemVault({ platform: "linux", run, home: root, program: join(beside, "openrho-cli") });
  await vault.set(ACCOUNT, SECRET);
  assert.equal(await vault.get(ACCOUNT), SECRET);
  assert.equal(calls.at(-1)!.env!.LD_LIBRARY_PATH, join(beside, "linux-secret", "lib"));
  noSecretInArguments(calls);
});

test("linux: the computer's own secret-tool comes first, and with neither it says what to install", async () => {
  const present = recorder(() => ({ code: 0, stdout: SECRET }));
  await systemVault({ platform: "linux", run: present.run, home: root, program: join(root, "engine", "openrho-cli") }).get(ACCOUNT);
  assert.deepEqual([...new Set(present.calls.map((call) => call.command))], ["secret-tool"]);
  const none = recorder(() => "missing");
  const vault = systemVault({ platform: "linux", run: none.run, home: root, program: join(root, "nowhere", "openrho-cli") });
  await assert.rejects(vault.get(ACCOUNT), (error: unknown) => error instanceof VaultUnavailable && error.reason === "missing-tool");
});

test("linux: the app's own process finds the tool in its resources, not beside its program", async () => {
  const resources = join(root, "app", "resources");
  mkdirSync(join(resources, "linux-secret"), { recursive: true });
  writeFileSync(join(resources, "linux-secret", "secret-tool"), "");
  const own = join(resources, "linux-secret", "secret-tool");
  const { run } = recorder((call) => (call.command === own ? { code: 0, stdout: SECRET } : "missing"));
  // What Electron sets in the app's main process; the voice and feedback code there open the vault with no options.
  Object.assign(process, { resourcesPath: resources });
  try {
    assert.equal(await systemVault({ platform: "linux", run, home: root }).get(ACCOUNT), SECRET);
  } finally {
    delete (process as { resourcesPath?: string }).resourcesPath;
  }
});
