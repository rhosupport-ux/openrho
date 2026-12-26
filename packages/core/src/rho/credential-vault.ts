/**
 * Where the cloud session token lives: the operating system's own credential store, reached through the platform's
 * command, with the secret on stdin and never in an argument (arguments show up in process listings). Nothing here
 * writes the token to a file this program owns, and nothing falls back to one: with no usable store it says so.
 *
 *   macOS    Keychain, `security -i` (commands read from stdin)
 *   Linux    libsecret, `secret-tool` (needs a running secret service)
 *   Windows  DPAPI, called directly, or through PowerShell where that cannot be: only the blob the OS protected for this user is written to disk
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Dpapi } from "#dpapi";

/** Why a machine cannot keep a secret in its credential store, kept as a small closed set so no backend's own words travel with it. */
export type VaultReason = "missing-tool" | "no-bus" | "locked" | "other";

/** What a person reads when their sign-in cannot be kept here, and what to do about it. */
export function vaultProblem(reason: VaultReason, platform: NodeJS.Platform = process.platform) {
  if (reason === "locked") return "Your computer's password store is locked. Unlock it, then try again."
  if (platform !== "linux") return "Your computer's password store did not answer, so your sign-in can't be kept safe. Try again."
  if (reason === "missing-tool")
    return "This computer has no safe place for your sign-in yet. Install libsecret-tools (on Fedora and Arch: libsecret), then try again."
  return "This computer has no safe place for your sign-in yet. Start a password store such as GNOME Keyring or KWallet, then try again."
}

export class VaultUnavailable extends Error {
  /** Which kind of problem it is, so a caller can say something useful without repeating the backend's own words. */
  readonly reason: VaultReason;
  constructor(message: string, reason: VaultReason = "other") {
    super(message);
    this.reason = reason;
  }
}

export interface CredentialVault {
  /**
   * Why this machine cannot keep a secret in its credential store, or null when it can. Stores nothing.
   * "missing-tool" the platform's store command is not installed; "no-bus" no D-Bus session bus; "locked" the
   * store is running but locked; "other" anything else. The backend's own diagnostic is classified, never echoed.
   */
  available(): Promise<VaultReason | null>;
  set(account: string, secret: string): Promise<void>;
  /**
   * The secret, or null when there is none for this account. Throws VaultUnavailable when the store cannot be used,
   * or (on Linux) when a miss cannot be told apart from a failed unlock: a null there is a confirmed absence only.
   */
  get(account: string): Promise<string | null>;
  /**
   * The token, or null ONLY on positive evidence that no entry matches, for RECONCILIATION only (finishing a
   * delete/cleanup of an entry that is meant to be gone). A Linux silent miss (exit 1 with no output) can mean an
   * absent entry OR a locked one whose secret cannot be read, so it is NOT absence: probe asks the store for presence
   * evidence that includes locked items (secret-tool search lists them without unlocking and without printing a locked
   * secret). Nothing listed is a confirmed absence (null); an item listed is present and its token is returned when the
   * store can read it, so a readable token is revoked before it is deleted. A store that cannot say - present but
   * unreadable, or one that cannot be used at all (locked, no bus, a timeout, a missing command) - throws, so a token
   * that might still be there is never dropped unrevoked.
   */
  probe(account: string): Promise<string | null>;
  delete(account: string): Promise<void>;
}

export type RunCommand = (command: string, args: string[], stdin?: string, env?: Record<string, string>) => Promise<{ code: number; stdout: string; stderr: string }>;

const SERVICE = "rho-cloud";
const TOKEN = /^[A-Za-z0-9._~+/=-]{8,512}$/;
const ACCOUNT = /^[A-Za-z0-9:/._-]{1,200}$/;
/** What a store command that never answered reports; the deadline covers service activation, search, IPC and the write, so a timeout alone does not say why the store stopped answering. */
const DID_NOT_ANSWER = "did not answer";
/** Starting PowerShell alone takes many seconds on a slow or busy Windows computer, so it gets longer than the others. */
const DEADLINE_MS = process.platform === "win32" ? 60_000 : 15_000;

export const runCommand: RunCommand = (command, args, stdin = "", env) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
  let stdout = "";
  let stderr = "";
  const timer = setTimeout(() => { child.kill(); reject(new VaultUnavailable(`${command} ${DID_NOT_ANSWER}`)); }, DEADLINE_MS);
  child.stdout.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  child.once("error", (error) => { clearTimeout(timer); reject(error); });
  child.once("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }); });
  child.stdin.on("error", () => { /* the command exited before reading: its exit code says why */ });
  child.stdin.end(stdin);
});

function checked(account: string, secret?: string): void {
  if (!ACCOUNT.test(account)) throw new Error("not a valid account name for the credential store");
  if (secret !== undefined && !TOKEN.test(secret)) throw new Error("not a valid session token; nothing was stored");
}

/** Windows' store without another program: the blob on disk is the one PowerShell would write, so either opens it. */
function directStore(dpapi: NonNullable<ReturnType<typeof Dpapi.open>>, home: string, file: (account: string) => string) {
  const read = async (account: string): Promise<string | null> => {
    let blob: string;
    try { blob = readFileSync(file(account), "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new VaultUnavailable("no credential store: the protected file could not be read");
    }
    try { return Buffer.from(dpapi.unprotect(Buffer.from(blob.trim(), "base64"))).toString("utf8"); }
    catch { throw new VaultUnavailable("no credential store: Windows could not unprotect it"); }
  };
  return {
    async set(account: string, secret: string) {
      try {
        mkdirSync(home, { recursive: true });
        writeFileSync(file(account), Buffer.from(dpapi.protect(Buffer.from(secret, "utf8"))).toString("base64"));
      } catch { throw new VaultUnavailable("no credential store: Windows could not protect it"); }
    },
    get: read,
    probe: read, // a missing file is a confirmed absence; any other failure throws
    async delete(account: string) {
      try { rmSync(file(account), { force: true }); }
      catch { throw new VaultUnavailable("no credential store: the protected file could not be removed"); }
      if (existsSync(file(account))) throw new VaultUnavailable("no credential store: the secret is still there after it was removed");
    },
  };
}

export function systemVault(options: { platform?: NodeJS.Platform; run?: RunCommand; home?: string; dpapi?: ReturnType<typeof Dpapi.open>; program?: string } = {}): CredentialVault {
  const platform = options.platform ?? process.platform;
  const run = options.run ?? runCommand;
  const home = options.home ?? "";
  const call = async (command: string, args: string[], stdin?: string, env?: Record<string, string>) => {
    try { return await run(command, args, stdin, env); }
    catch (error) {
      if (error instanceof VaultUnavailable) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      // A spawn error is the operating system saying the command is not there (or not runnable): the command itself never answered.
      throw new VaultUnavailable(`${command} is not available: ${code ?? (error as Error).message}`, code === "ENOENT" ? "missing-tool" : "other");
    }
  };

  /** `check` writes, reads back and removes a throwaway secret in one go, where doing it step by step is slow. */
  const backend: Pick<CredentialVault, "get" | "set" | "delete" | "probe"> & { check?: (account: string, secret: string) => Promise<void> } = (() => {
    if (platform === "linux") {
      // What a backend prints is never part of the message: the commands are handed the secret, so their own diagnostics are not a safe thing to show.
      // Instead the diagnostic is classified into a small reason a caller can act on. Only the diagnostics libsecret is documented to print
      // are recognized, and the child runs under LC_ALL=C (below) so that text is the English form matched here.
      // Only an explicit lock wording is "locked": a bare "unlock" (for example an UnknownMethod naming Unlock) or any
      // other mention is not evidence the collection is locked, and stays "other".
      const LOCKED = ["collection is locked", "locked collection", "locked object", "failed to unlock"];
      const NO_BUS = [
        "cannot autolaunch",                             // "Cannot autolaunch D-Bus without X11 $DISPLAY"
        "cannot connect to the d-bus session bus",
        "failed to connect to the d-bus session bus",
        "could not connect: no such file or directory",  // the session bus socket is not there
      ];
      const reason = (stderr: string): VaultReason => {
        const text = stderr.toLowerCase();
        if (LOCKED.some((diagnostic) => text.includes(diagnostic))) return "locked";
        if (NO_BUS.some((diagnostic) => text.includes(diagnostic))) return "no-bus";
        // A D-Bus error that a service or a method is unavailable is not proof the bus is absent, and anything ambiguous stays "other".
        return "other";
      };
      const unavailable = (what: string, result: { stderr: string }) => new VaultUnavailable(`no credential store: ${what}`, reason(result.stderr));
      // The C locale is forced so secret-tool's diagnostics are the documented English strings the classifier matches.
      // A command that never answered keeps its unqualified "other" reason: the deadline covers service activation,
      // search, IPC and the write, so a timeout is not proof of a locked keyring (a hung provider or a slow bus can
      // outlast it). Only an explicit lock wording makes the store "locked".
      // An AppImage cannot ask for a package, so the app lays its own secret-tool beside the engine. Only for a computer
      // that has none; it talks to the same password store, so where a sign-in is kept does not change.
      // The app's own process (Electron) keeps the package's files in its resources; the engine has them beside itself.
      const resources = (process as { resourcesPath?: string }).resourcesPath;
      const own = join(resources ?? dirname(options.program ?? process.execPath), "linux-secret");
      const callTool = async (args: string[], stdin?: string) => {
        try { return await call("secret-tool", args, stdin, { LC_ALL: "C" }); }
        catch (error) {
          if (!(error instanceof VaultUnavailable && error.reason === "missing-tool") || !existsSync(join(own, "secret-tool"))) throw error;
          return call(join(own, "secret-tool"), args, stdin, { LC_ALL: "C", LD_LIBRARY_PATH: join(own, "lib") });
        }
      };
      // A matching item is printed by `search` as its own block that starts with its "[path]" line; nothing listed is
      // positive proof the entry is absent. search lists locked and unlocked items alike and, without --unlock, never
      // unlocks one (libsecret loads a secret only for the items that are not locked), so a locked entry is listed
      // without its secret.
      const listsItem = (stdout: string): boolean => /^\[/m.test(stdout);
      const search = async (account: string) => {
        const found = await callTool(["search", "--all", "service", SERVICE, "account", account]);
        if (found.code !== 0) throw unavailable("secret-tool could not search for it", found);
        return found;
      };
      return {
        async set(account, secret) {
          const stored = await callTool(["store", "--label=RHO cloud session", "service", SERVICE, "account", account], secret);
          if (stored.code !== 0) throw unavailable("secret-tool could not store it", stored);
        },
        async get(account) {
          const found = await callTool(["lookup", "service", SERVICE, "account", account]);
          if (found.code === 0) return found.stdout.replace(/\r?\n$/, "");
          if (found.code === 1 && !found.stderr.trim()) return null;
          throw unavailable("secret-tool could not be used", found);
        },
        async probe(account) {
          const found = await callTool(["lookup", "service", SERVICE, "account", account]);
          if (found.code === 0) return found.stdout.replace(/\r?\n$/, "");
          if (found.code === 1 && !found.stderr.trim()) {
            // A silent miss is an absent entry OR a locked one whose secret cannot be read: only search says which.
            // search's own result carries the lock wording that lookup kept silent about, so it is what gets classified.
            const listed = await search(account);
            if (!listsItem(listed.stdout)) return null;
            throw unavailable("secret-tool could not read the entry it listed", listed);
          }
          throw unavailable("secret-tool could not be used", found);
        },
        async delete(account) {
          const cleared = await callTool(["clear", "service", SERVICE, "account", account]);
          if (cleared.code > 1 || (cleared.code === 1 && cleared.stderr.trim())) throw unavailable("secret-tool could not clear it", cleared);
          // clear exits 1 with no output when it removed nothing (an absent entry, or a locked one it could not
          // delete), so its exit code is not proof: only search listing nothing is.
          if (listsItem((await search(account)).stdout)) throw new VaultUnavailable("no credential store: the secret is still there after it was removed");
        },
      };
    }
    if (platform === "darwin") {
      const read = async (account: string): Promise<string | null> => {
        const found = await call("security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"]);
        if (found.code === 0) return found.stdout.replace(/\r?\n$/, "");
        if (found.code === 44) return null; // errSecItemNotFound: a confirmed absence
        throw new VaultUnavailable(`no credential store: the Keychain could not be read`);
      };
      return {
        async set(account, secret) {
          const stored = await call("security", ["-i"], `add-generic-password -U -s "${SERVICE}" -a "${account}" -w "${secret}"\n`);
          if (stored.code !== 0) throw new VaultUnavailable(`no credential store: the Keychain refused it`);
        },
        get: read,
        probe: read, // errSecItemNotFound is a confirmed absence; any other failure throws
        async delete(account) {
          const gone = await call("security", ["-i"], `delete-generic-password -s "${SERVICE}" -a "${account}"\n`);
          if (gone.code !== 0) throw new VaultUnavailable("no credential store: the Keychain could not remove it");
          if ((await read(account)) !== null) throw new VaultUnavailable("no credential store: the secret is still there after it was removed");
        },
      };
    }
    if (platform === "win32") {
      const file = (account: string) => join(home, `cloud-${createHash("sha256").update(account).digest("hex").slice(0, 16)}.dpapi`);
      // Every start of PowerShell takes ten seconds and more on a busy computer, and one sign-in needs many.
      const dpapi = options.dpapi ?? (options.run ? undefined : Dpapi.open());
      if (dpapi) return directStore(dpapi, home, file);
      const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`;
      const shell = (script: string, stdin?: string) => call("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], stdin);
      const load = "Add-Type -AssemblyName System.Security;";
      // Opening a blob starts PowerShell, and one sign-in asks for the same few secrets many times over. The same blob
      // always holds the same secret, so it is opened once; a replaced or removed file is a different answer.
      const opened = new Map<string, { blob: string; secret: Promise<string | null> }>();
      const read = async (account: string): Promise<string | null> => {
        let blob: string;
        try { blob = readFileSync(file(account), "utf8"); }
        catch { opened.delete(account); return open(account); }
        const known = opened.get(account);
        if (known?.blob === blob) return known.secret;
        const entry = { blob, secret: open(account) };
        opened.set(account, entry);
        const forget = () => { if (opened.get(account) === entry) opened.delete(account); };
        // A read that failed says nothing about the secret, so the next caller asks again.
        entry.secret.then((secret) => { if (secret === null) forget(); }, forget);
        return entry.secret;
      };
      const open = async (account: string): Promise<string | null> => {
        const done = await shell(`${load}$f=${quoted(file(account))};if(-not(Test-Path -LiteralPath $f)){exit 3};$b=[Convert]::FromBase64String([IO.File]::ReadAllText($f));[Console]::Out.Write([Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser')))`);
        if (done.code === 3) return null;
        if (done.code !== 0) throw new VaultUnavailable(`no credential store: Windows could not unprotect it`);
        return done.stdout.replace(/\r?\n$/, "");
      };
      return {
        async set(account, secret) {
          mkdirSync(home, { recursive: true });
          const done = await shell(`${load}$s=[Console]::In.ReadToEnd().Trim();$p=[System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,'CurrentUser');[IO.File]::WriteAllText(${quoted(file(account))},[Convert]::ToBase64String($p))`, secret);
          if (done.code !== 0) throw new VaultUnavailable(`no credential store: Windows could not protect it`);
        },
        // One start of PowerShell, not five: each can take over ten seconds on a slow computer, and a sign-in waits for this.
        async check(account, secret) {
          mkdirSync(home, { recursive: true });
          const done = await shell(`$ErrorActionPreference='Stop';${load}$f=${quoted(file(account))};$s=[Console]::In.ReadToEnd().Trim();try{$p=[System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,'CurrentUser');[IO.File]::WriteAllText($f,[Convert]::ToBase64String($p));$b=[Convert]::FromBase64String([IO.File]::ReadAllText($f));$r=[Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))}finally{Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue};if(($r -cne $s) -or (Test-Path -LiteralPath $f)){exit 4}`, secret);
          if (done.code !== 0) throw new VaultUnavailable("no credential store: Windows could not protect, read back and remove a test secret");
        },
        get: read,
        probe: read, // a missing file is a confirmed absence; any other failure throws
        async delete(account) {
          const done = await shell(`Remove-Item -LiteralPath ${quoted(file(account))} -Force -ErrorAction SilentlyContinue`);
          if (done.code !== 0) throw new VaultUnavailable("no credential store: the protected file could not be removed");
          if ((await read(account)) !== null) throw new VaultUnavailable("no credential store: the secret is still there after it was removed");
        },
      };
    }
    const none = async (): Promise<never> => { throw new VaultUnavailable(`no credential store is known for ${platform}`); };
    return { set: none, get: none, probe: none, delete: none };
  })();

  const api: CredentialVault = {
    async available() {
      // Readable is not enough: write a throwaway secret, read it back and remove it.
      const probe = `probe-${randomUUID()}`;
      try {
        if (backend.check) {
          await backend.check(probe, `probe-value-${randomUUID()}`);
          return null;
        }
        await backend.get(probe);
        await api.set(probe, `probe-value-${randomUUID()}`);
        await api.delete(probe);
        return null;
      } catch (error) {
        // The one-go check removes its own file, and one more start would double the wait.
        if (!backend.check) await backend.delete(probe).catch(() => undefined);
        if (error instanceof VaultUnavailable) return error.reason;
        throw error;
      }
    },
    async set(account, secret) {
      checked(account, secret);
      await backend.set(account, secret);
      // Believe the store only when it gives the same secret back.
      if ((await backend.get(account)) !== secret) throw new VaultUnavailable("no credential store: what was stored could not be read back");
    },
    async get(account) {
      checked(account);
      const secret = await backend.get(account);
      // On Linux, secret-tool exits 1 with no output both when an entry is missing and when an unlock failed, so a null
      // there is not a confirmed absence (GCM secretservice-headless troubleshooting table). It is reported as such so a
      // caller keeps a recorded session instead of calling its token gone. The probe and the read-back checks use
      // backend.get directly, where a miss must read as no entry.
      if (secret === null && platform === "linux") throw new VaultUnavailable("no credential store: the store could not confirm the entry", "other");
      return secret;
    },
    async probe(account) {
      // Reconciliation only. Positive absence evidence comes from the store itself (on Linux, secret-tool search
      // lists matching items, locked or not, without unlocking), so a silent miss is not read as an absence: it
      // throws unless the store proves no entry matches. See the interface note.
      checked(account);
      return backend.probe(account);
    },
    async delete(account) {
      checked(account);
      // Each store confirms the entry is really gone in the way it can (Linux: a search that lists nothing), so a
      // delete that removed nothing is an error rather than a success.
      await backend.delete(account);
    },
  };
  return api;
}
