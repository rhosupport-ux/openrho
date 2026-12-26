import { describe, expect, test } from "bun:test"
import { joined, secret, within } from "./folders"
import { houseTools, toolsFor } from "./spec"

describe("the chosen folder check", () => {
  const notes = ["/home/alex/notes"]

  // [the path the AI asks for, the clean absolute path inside a chosen folder, or undefined]
  const posix: [string, string | undefined][] = [
    ["/home/alex/notes/today.md", "/home/alex/notes/today.md"],
    ["/home/alex/notes", "/home/alex/notes"],
    ["today.md", "/home/alex/notes/today.md"],
    ["daily/today.md", "/home/alex/notes/daily/today.md"],
    ["/home/alex/notes/./daily/../today.md", "/home/alex/notes/today.md"],
    ["/home/alex/notes/../notes", "/home/alex/notes"],
    ["/home/alex/notes/../other/secret.txt", undefined],
    ["/home/alex/notes/../../etc/passwd", undefined],
    ["/home/alex/notes2/today.md", undefined],
    ["/home/alex/notes-old/today.md", undefined],
    ["/home/alex/notesX", undefined],
    ["/home/alex", undefined],
    ["/home/Alex/Notes/today.md", undefined],
    ["/a/b/../bc", undefined],
    ["", undefined],
  ]

  test("holds only paths inside a chosen folder, by whole path parts", () => {
    for (const [path, found] of posix) expect(within(path, notes)?.path).toBe(found)
  })

  const windows = ["C:\\work\\notes"]

  const win: [string, string | undefined][] = [
    ["C:\\work\\notes\\today.md", "C:/work/notes/today.md"],
    ["c:\\WORK\\notes\\today.md", "c:/WORK/notes/today.md"],
    ["C:/work/notes/today.md", "C:/work/notes/today.md"],
    ["C:\\work\\notes\\..\\other\\a.md", undefined],
    ["C:\\work\\notes\\a\\..\\..\\b.md", undefined],
    ["C:\\work\\notes2\\a.md", undefined],
    ["C:\\work\\notes-old\\a.md", undefined],
    ["D:\\work\\notes\\a.md", undefined],
    ["\\\\server\\share\\notes\\a.md", undefined],
  ]

  test("compares Windows drive letters without case, and never across drives", () => {
    for (const [path, found] of win) expect(within(path, windows)?.path).toBe(found)
  })

  test("names the folder it was found in, and keeps a share inside itself", () => {
    expect(within("/srv/a/x.md", ["/srv/a", "/srv/b"])?.folder).toBe("/srv/a")
    expect(within("/srv/b/x.md", ["/srv/a", "/srv/b"])?.folder).toBe("/srv/b")
    expect(within("\\\\server\\share\\notes\\a.md", ["\\\\server\\share\\notes"])?.folder).toBe(
      "\\\\server\\share\\notes",
    )
    expect(within("\\\\server\\share\\notes2\\a.md", ["\\\\server\\share\\notes"])).toBeUndefined()
  })

  test("an empty entry in the list holds nothing", () => {
    expect(within("/etc/passwd", [""])).toBeUndefined()
    expect(within("/etc/passwd", ["", "/etc/passwd"])?.folder).toBe("/etc/passwd")
  })
})

describe("key and password files", () => {
  const cases: [string, boolean][] = [
    ["/home/alex/notes/.env", true],
    ["/home/alex/notes/.env.local", true],
    ["/home/alex/notes/.env.example", true],
    ["/home/alex/notes/.envrc", true],
    ["/home/alex/notes/server.pem", true],
    ["/home/alex/notes/tls.key", true],
    ["/home/alex/notes/id_rsa", true],
    ["/home/alex/notes/id_ed25519", true],
    ["/home/alex/notes/id_rsa.pub", false],
    ["/home/alex/notes/auth.json", true],
    ["/home/alex/notes/credentials.json", true],
    ["/home/alex/notes/credentials", true],
    ["/home/alex/notes/.ssh/id_rsa", true],
    ["/home/alex/notes/.ssh/config", false],
    ["/home/alex/notes/today.md", false],
    ["/home/alex/notes/keys.md", false],
    ["C:\\Users\\alex\\.ssh\\id_rsa", true],
    ["C:\\Users\\alex\\notes\\a.md", false],
    ["/proc/self/environ", true],
    ["/proc/1234/mem", true],
    ["/proc/1234/fd/3", true],
    ["C:/Windows/System32/config/SAM", true],
    ["C:/Windows/System32/config/SYSTEM", true],
    ["C:/Windows/System32/config/SECURITY", true],
    ["/proc/self/status", false],
    ["/home/alex/notes/id_notes.md", false],
  ]

  test("never lets a key or password file be read", () => {
    for (const [path, blocked] of cases) expect(secret(path)).toBe(blocked)
  })

  test("a key file under a name that Windows shortens to it", () => {
    for (const path of [
      "C:\\work\\server.pem.",
      "C:\\work\\auth.json ",
      "C:\\work\\auth.json. .",
      "C:\\work\\server.key::$DATA",
      "C:/work/id_rsa.pub::$DATA:x/../server.pem.",
      "C:\\Users\\alex\\.ssh.\\work",
      "C:\\Users\\alex\\.aws \\credentials",
    ])
      expect(secret(path)).toBe(true)

    expect(secret("C:\\work\\notes.txt.")).toBe(false)
  })
})

describe("joining a found path to its folder", () => {
  test("keeps the folder's own separator", () => {
    expect(joined("/home/alex/notes", "daily/today.md")).toBe("/home/alex/notes/daily/today.md")
    expect(joined("/home/alex/notes/", "daily/today.md")).toBe("/home/alex/notes/daily/today.md")
    expect(joined("C:\\work\\notes", "daily\\today.md")).toBe("C:\\work\\notes\\daily\\today.md")
    expect(joined("C:\\work\\notes", "C:\\work\\notes\\a.md")).toBe("C:\\work\\notes\\a.md")
  })
})

describe("the tools offered", () => {
  const names = (offered: { name: string }[]) => offered.map((tool) => tool.name)

  test("offers the folder tools only when a folder was chosen", () => {
    expect(names(toolsFor([]))).not.toContain("find_in_folders")
    expect(names(toolsFor([]))).not.toContain("read_file")
    expect(names(toolsFor(["  "]))).not.toContain("find_in_folders")
    expect(names(toolsFor(["/home/alex/notes"]))).toContain("find_in_folders")
    expect(names(toolsFor(["/home/alex/notes"]))).toContain("read_file")
    expect(names(houseTools("full", []))).not.toContain("read_file")
    expect(names(houseTools("full", ["/home/alex/notes"]))).toContain("read_file")
  })

  test("gives a small model the folder tools only once a folder was chosen", () => {
    expect(names(houseTools("small", []))).toEqual(["read_session", "send_message", "interrupt_session", "look"])
    expect(names(houseTools("small", ["/home/alex/notes"]))).toEqual([
      "read_session",
      "send_message",
      "interrupt_session",
      "find_in_folders",
      "read_file",
      "look",
    ])
  })
})
