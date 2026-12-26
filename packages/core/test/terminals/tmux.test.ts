import { describe, expect, test } from "bun:test"
import { Tmux } from "../../src/terminals/tmux"

const line = (over: Partial<Record<string, string>> = {}) =>
  [
    over.session ?? "hq",
    over.id ?? "@3",
    over.index ?? "2",
    over.name ?? "claude-a",
    over.bell ?? "0",
    over.activity ?? "1798207912",
    over.cols ?? "120",
    over.rows ?? "40",
    over.command ?? "claude",
    over.cwd ?? "/home/n",
    over.dead ?? "0",
    over.exit ?? "",
  ].join("\t")

describe("reading tmux", () => {
  test("a window", () =>
    expect(Tmux.parse(line({ bell: "1" }))).toEqual([
      {
        session: "hq",
        id: "@3",
        index: 2,
        name: "claude-a",
        bell: true,
        activity: 1798207912000,
        cols: 120,
        rows: 40,
        command: "claude",
        cwd: "/home/n",
        dead: false,
        exitCode: undefined,
        since: undefined,
      },
    ]))
  test("our own views never show up as windows of the person", () =>
    expect(
      Tmux.parse([line(), line({ session: Tmux.viewName({ session: "hq", window: "@3" }, "ab12") })].join("\n")),
    ).toHaveLength(1))
  test("a line tmux cut or changed is left out, the rest stays", () =>
    expect(Tmux.parse(["garbage", line()].join("\n"))).toHaveLength(1))
  test("a view's name gives its window back, whatever the session is called", () => {
    for (const session of ["hq", "mein Büro 🐻", "a=b", "-x"])
      expect(Tmux.viewed(Tmux.viewName({ session, window: "@12" }, "ab12"))).toEqual({ session, window: "@12" })
    expect(Tmux.viewed("hq")).toBeUndefined()
    expect(Tmux.viewed("openrho_%%%_ab12")).toBeUndefined()
  })
  test("a view's name is one tmux keeps as it is", () =>
    expect(Tmux.viewName({ session: "a.b:c", window: "@1" }, "ab12")).toMatch(/^[A-Za-z0-9_-]+$/))
  test("a window is found by name, then by number; two of one name are not guessed", () => {
    const windows = Tmux.parse(
      [line(), line({ id: "@4", index: "3", name: "codex" }), line({ id: "@5", index: "4", name: "codex" })].join("\n"),
    )
    expect(Tmux.find(windows, { session: "hq", window: "claude-a" })?.id).toBe("@3")
    expect(Tmux.find(windows, { session: "hq", window: "3" })?.id).toBe("@4")
    expect(Tmux.find(windows, { session: "hq", window: "@5" })?.id).toBe("@5")
    expect(Tmux.find(windows, { session: "hq", window: "codex" })).toBeUndefined()
    expect(Tmux.find(windows, { session: "hq" })?.id).toBe("@3")
    expect(Tmux.find(windows, { session: "h" })).toBeUndefined()
  })
  test("a window kept by its id is that one until tmux is started anew; then its name counts", () => {
    const at = (since: string, ...lines: string[]) => Tmux.parse(lines.map((item) => `${item}\t${since}`).join("\n"))
    const [kept] = at("100", line({ id: "@4", name: "claude" }))
    const ref = Tmux.pin(kept!)
    expect(ref).toEqual({ session: "hq", window: "claude", id: "@4", since: 100 })
    const twin = line({ id: "@3", name: "claude" })
    expect(Tmux.find(at("100", twin, line({ id: "@4", name: "sleep" })), ref)?.id).toBe("@4")
    expect(Tmux.find(at("100", line({ id: "@4", session: "moved" })), ref)?.id).toBe("@4")
    expect(Tmux.find(at("100", twin), ref)).toBeUndefined()
    expect(Tmux.find(at("200", twin, line({ id: "@4", name: "other" })), ref)?.id).toBe("@3")
  })
  test("the last lines, without the empty end", () =>
    expect(Tmux.lastLines("a\n\nb  \nc\n\n\n", 3)).toEqual(["", "b", "c"]))
})
