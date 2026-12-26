import { describe, expect, test } from "bun:test"
import { commandKind } from "./command-kind.js"

const kind = (command: string) => commandKind(command)?.kind

describe("commandKind", () => {
  test("another computer, and what runs there", () => {
    expect(commandKind("ssh rhobear-vps systemctl restart web")).toEqual({
      kind: "ssh",
      host: "rhobear-vps",
      rest: "systemctl restart web",
    })
    expect(commandKind("ssh -i ~/.ssh/key -p 2222 root@10.0.0.4 'docker ps'")).toEqual({
      kind: "ssh",
      host: "10.0.0.4",
      rest: "docker ps",
    })
    expect(commandKind("timeout 60 ssh -o BatchMode=yes build")).toEqual({ kind: "ssh", host: "build", rest: "" })
    expect(commandKind("scp out.zip web:/srv/")).toMatchObject({ kind: "ssh", host: "web" })
    expect(commandKind("rsync -a dist/ deploy@web:/srv/")).toMatchObject({ kind: "ssh", host: "web" })
    expect(commandKind("rsync -a dist/ backup/")).toBeUndefined()
  })

  test("tests, builds, installs and git by the program, not by a word in the line", () => {
    for (const line of [
      "bun test order",
      "npm run test:unit",
      "cd app && pnpm test",
      "CI=1 npx vitest run",
      "python3 -m pytest -q",
      "cargo test",
      "go test ./...",
      "node --test tests/a.cjs",
      "make check",
    ])
      expect([line, kind(line)]).toEqual([line, "test"])

    for (const line of ["bun run build", "cargo build --release", "vite build", "tsc -b", "make", "docker build ."])
      expect([line, kind(line)]).toEqual([line, "build"])

    for (const line of ["npm i", "bun add zod", "pip install rich", "sudo apt-get install -y ripgrep", "uv sync"])
      expect([line, kind(line)]).toEqual([line, "install"])

    expect(commandKind("git -C ../rho push origin main")).toEqual({ kind: "git", rest: "push origin main" })
    expect(commandKind("cd rho && git status")).toEqual({ kind: "git", rest: "status" })

    for (const line of ["ls -la", "cat test.log", "grep -r build src", "echo git", ""])
      expect([line, kind(line)]).toEqual([line, undefined])
  })

  test("of several the one that says most, also inside bash -c", () => {
    expect(kind("git pull && npm install && npm test")).toBe("test")
    expect(kind("git pull && npm install")).toBe("install")
    expect(kind("bash -lc 'cd x && bun test'")).toBe("test")
    expect(commandKind("cd x && ssh web 'git pull && npm test'")).toMatchObject({ kind: "ssh", host: "web" })
  })
})
