import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  CHAT_ROUTES,
  chatFolderAllowed,
  chatRouteAllowed,
  directoryAllowed,
  phoneRequired,
  REMOTE_ROUTES,
  REMOTE_ROUTES_SHA256,
  remoteRouteAllowed,
  uploadAllowed,
} from "../src/rho/remote-routes"

test("the list is the cloud's: 93 routes, no machine-wide file routes", () => {
  expect(REMOTE_ROUTES.length).toBe(93)
  expect(REMOTE_ROUTES_SHA256).toBe("59939a355b4228bdb111dcab883888c8a8b95371518786269be010bd52eaf307")
  for (const method of ["GET", "POST"])
    for (const path of [
      "/api/experimental/machine/file/list",
      "/api/experimental/machine/file/read",
      "/api/experimental/machine/file/ticket",
    ]) {
      expect(remoteRouteAllowed(method, path)).toBe(false)
    }
})

test("the route list is the one the cloud relay pins (sha256 of JSON.stringify(routes), same value in rhobear-builds)", () => {
  expect(createHash("sha256").update(JSON.stringify(REMOTE_ROUTES)).digest("hex")).toBe(REMOTE_ROUTES_SHA256)
})

test("a name with the sign at which the router ends an address is refused; a file's own name may have it", () => {
  expect(remoteRouteAllowed("GET", "/api/session/ses_1/message")).toBe(true)
  expect(remoteRouteAllowed("GET", "/api/session/ses_1;x/message")).toBe(false)
  expect(remoteRouteAllowed("GET", "/api/session/ses_1%3Bx/message")).toBe(true)
})

test("every native route in the list is a real OpenRho route with that method", () => {
  const openapi = JSON.parse(readFileSync(join(import.meta.dir, "../../protocol/openapi.json"), "utf8")) as {
    paths: Record<string, Record<string, unknown>>
  }
  for (const [method, pattern] of REMOTE_ROUTES) {
    if (!pattern.startsWith("/api/")) continue
    // Raw routes, because pieces of a folder are bytes: server/test/keep-running-route.test.ts calls each through this list.
    if (pattern.startsWith("/api/experimental/keep-running/")) continue
    const path = pattern.replace(/:([A-Za-z]+)/g, "{$1}")
    expect({ route: `${method} ${pattern}`, found: Boolean(openapi.paths[path]?.[method.toLowerCase()]) }).toEqual({
      route: `${method} ${pattern}`,
      found: true,
    })
  }
})

test("the phone gets no process names, no paths and no disk: memory and disk stay on the computer", () => {
  for (const [method, path] of [
    ["GET", "/api/experimental/memory-disk"],
    ["GET", "/api/experimental/memory-disk/place"],
    ["POST", "/api/experimental/memory-disk/processes"],
    ["POST", "/api/experimental/memory-disk/clear"],
    ["GET", "/api/experimental/memory-disk/copies"],
    ["PUT", "/api/experimental/memory-disk/copies"],
    ["POST", "/api/experimental/memory-disk/copies/run"],
  ] as const)
    expect({ method, path, allowed: remoteRouteAllowed(method, path) }).toEqual({ method, path, allowed: false })
})

test("the phone's sessions, messages, events, models, files and voice are allowed", () => {
  for (const [method, path] of [
    ["GET", "/v1/health"],
    ["POST", "/v1/sessions"],
    ["GET", "/v1/sessions/openrho:ses_1/events"],
    ["GET", "/api/info"],
    ["GET", "/api/event"],
    ["GET", "/api/session"],
    ["POST", "/api/session"],
    ["GET", "/api/session/ses_1/message"],
    ["POST", "/api/session/ses_1/prompt"],
    ["POST", "/api/session/ses_1/interrupt"],
    ["POST", "/api/session/ses_1/permission/per_1/reply"],
    ["GET", "/api/model"],
    ["GET", "/api/fs/read/src/a b.ts"],
    ["POST", "/api/experimental/fs/write"],
    ["GET", "/api/experimental/media/abc123"],
    ["POST", "/api/experimental/voice/session"],
    ["GET", "/api/experimental/voice/makers"],
    ["GET", "/api/experimental/voice/makers/openrouter/models"],
    ["GET", "/api/experimental/voice/makers/openrouter/voices"],
    ["POST", "/api/experimental/voice/speech"],
    ["POST", "/api/experimental/voice/transcription"],
  ] as const)
    expect({ method, path, allowed: remoteRouteAllowed(method, path) }).toEqual({ method, path, allowed: true })
})

test("the phone may list this computer's projects, read-only; changing them and the raw provider list stay local", () => {
  expect(remoteRouteAllowed("GET", "/api/project")).toBe(true)
  expect(remoteRouteAllowed("PATCH", "/api/project")).toBe(false)
  expect(remoteRouteAllowed("GET", "/api/provider")).toBe(false)
})

test("terminals, shells, pairing, credentials, config and memory stay local-only, and nothing is installed or removed", () => {
  for (const [method, path] of [
    ["GET", "/api/shell"],
    ["POST", "/api/shell"],
    ["POST", "/api/session/ses_1/shell"],
    ["POST", "/api/experimental/session/ses_1/terminal"],
    ["GET", "/api/pty"],
    ["GET", "/v1/terminals"],
    ["POST", "/api/experimental/machine/pair"],
    ["GET", "/api/credential"],
    ["POST", "/api/integration/rhobear/connect/oauth"],
    ["GET", "/api/config"],
    ["POST", "/api/experimental/push"],
    ["PUT", "/api/experimental/mcp/x"],
    ["DELETE", "/api/experimental/mcp/x"],
    ["PUT", "/api/experimental/mcp/x/y/may"],
    ["PATCH", "/api/experimental/config"],
    ["POST", "/api/experimental/automation"],
    ["GET", "/api/experimental/automation/aut_x"],
    ["POST", "/api/experimental/automation/aut_x/run"],
    ["POST", "/api/experimental/mcp/x/app/call"],
    ["GET", "/api/mcp/resource"],
    ["GET", "/api/integration/openai"],
    ["POST", "/api/integration/openai/connect/key"],
    ["POST", "/api/credential"],
    ["DELETE", "/api/credential/x"],
    ["POST", "/api/credential/x/activate"],
    ["POST", "/api/experimental/skill"],
    ["GET", "/api/experimental/skill/x/file/SKILL.md"],
    ["GET", "/api/experimental/memory"],
    ["GET", "/api/experimental/key-door"],
    ["POST", "/api/experimental/key-door/open"],
    ["POST", "/api/experimental/key-door/close"],
    ["POST", "/api/experimental/key-door/type"],
    ["GET", "/api/pair"],
    ["POST", "/api/pair"],
    ["PUT", "/api/session/ses_1/environment"],
    ["GET", "/api/experimental/rhobear/remote"],
    ["GET", "/api/experimental/rhobear/remote/chat/ses_1"],
    ["PUT", "/api/experimental/rhobear/remote/chat/ses_1"],
    ["DELETE", "/api/info"],
    ["PUT", "/api/model"],
    ["GET", "/"],
    ["GET", "/api"],
  ] as const)
    expect({ method, path, allowed: remoteRouteAllowed(method, path) }).toEqual({ method, path, allowed: false })
})

test("skills, connectors, timers, providers and pull requests ask which phone it is; nothing else changes for the phone", () => {
  const asks = REMOTE_ROUTES.filter(([method, pattern]) => phoneRequired(method, pattern.replace(/:[A-Za-z]+/g, "x")))
  expect(asks.map((route) => route.join(" "))).toEqual([
    "GET /api/integration",
    "GET /api/skill",
    "POST /api/experimental/skill/:skillID/turn",
    "GET /api/mcp",
    "POST /api/experimental/mcp/:server/connect",
    "POST /api/experimental/mcp/:server/disconnect",
    "GET /api/experimental/chat-connectors",
    "POST /api/experimental/chat-connectors",
    "PUT /api/experimental/mcp/:server/may",
    "GET /api/experimental/automation",
    "POST /api/experimental/automation/:automationID/pause",
    "POST /api/experimental/automation/:automationID/resume",
    "DELETE /api/experimental/automation/:automationID",
    "GET /api/vcs/pull-request",
    "GET /api/vcs/pushed",
    "PUT /api/experimental/push/device/:deviceID",
    "DELETE /api/experimental/push/device/:deviceID",
  ])
})

test("of everything push can do, a phone from away signs its own notices on and off, and only with its proof", () => {
  const openapi = JSON.parse(readFileSync(join(import.meta.dir, "../../protocol/openapi.json"), "utf8")) as {
    paths: Record<string, Record<string, unknown>>
  }
  const push = Object.entries(openapi.paths).filter(([path]) => path.startsWith("/api/experimental/push"))
  expect(push.length).toBeGreaterThan(3)
  const open = push.flatMap(([path]) =>
    ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]
      .filter((method) => remoteRouteAllowed(method, path.replace(/\{[A-Za-z]+\}/g, "x")))
      .map((method) => `${method} ${path}`),
  )
  const own = "/api/experimental/push/device/{deviceID}"
  expect(open).toEqual([`PUT ${own}`, `DELETE ${own}`])
  for (const method of ["PUT", "DELETE"]) expect(phoneRequired(method, "/api/experimental/push/device/x")).toBe(true)
})

test("a path that walks out of its route or hides a slash is refused", () => {
  for (const path of [
    "/api/session/../shell",
    "/api/session/ses_1/../../shell",
    "/api/session/%2e%2e/shell",
    "/api/session/ses_1%2Fshell/prompt",
    "/api/fs/read/../../etc/passwd",
    "/api/fs/read/a/%2e%2e/%2e%2e/b",
    "//api/info",
    "/api//session",
    "/api/session/",
    "/api/info/",
    "/api/session/ses_1\\..\\shell",
    "/api/%69nfo",
  ])
    expect({ path, allowed: remoteRouteAllowed("GET", path) || remoteRouteAllowed("POST", path) }).toEqual({
      path,
      allowed: false,
    })
})

test("uploads land only in the server's uploads folder, as the phone writes them", () => {
  const tmp = "/home/me/.cache/openrho/tmp"
  expect(uploadAllowed(`${tmp}/uploads/0b5f0a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/photo.jpg`, tmp)).toBe(true)
  expect(uploadAllowed(`${tmp}/uploads/x/../../../.bashrc`, tmp)).toBe(false)
  expect(uploadAllowed("/home/me/.bashrc", tmp)).toBe(false)
  expect(uploadAllowed(`${tmp}/uploads`, tmp)).toBe(false)
  expect(uploadAllowed(`${tmp}/uploads-evil/a`, tmp)).toBe(false)
  expect(uploadAllowed("uploads/a/b.jpg", tmp)).toBe(false)
  expect(uploadAllowed(undefined, tmp)).toBe(false)
  expect(uploadAllowed(`${tmp}/uploads/a/b\0.jpg`, tmp)).toBe(false)
  expect(uploadAllowed(`${tmp}/uploads/a/b.jpg`, "")).toBe(false)
  const windows = "C:/Users/me/AppData/Local/Temp/openrho"
  expect(uploadAllowed(`${windows}/uploads/a/b.jpg`, windows)).toBe(true)
  expect(
    uploadAllowed(
      "C:\\Users\\me\\AppData\\Local\\Temp\\openrho\\uploads\\a\\b.jpg",
      "C:\\Users\\me\\AppData\\Local\\Temp\\openrho",
    ),
  ).toBe(true)
  expect(
    uploadAllowed(
      "C:\\Users\\me\\AppData\\Local\\Temp\\openrho\\uploads\\..\\..\\x",
      "C:\\Users\\me\\AppData\\Local\\Temp\\openrho",
    ),
  ).toBe(false)
})

test("a request's folder must be inside one of this computer's projects or the uploads folder; never home, ~/.ssh or a walk out", () => {
  const home = "/home/me"
  const roots = ["/home/me/code/app", "/home/me/code/app-wt", "/", "/home/me", "/home", "/srv/site"]
  const uploads = "/tmp/rho/uploads"
  const ok = (dir: string) => directoryAllowed(dir, roots, { home, uploads })
  expect(ok("/home/me/code/app")).toBe(true)
  expect(ok("/home/me/code/app/src/lib")).toBe(true)
  expect(ok("/home/me/code/app-wt")).toBe(true)
  expect(ok("/srv/site")).toBe(true)
  expect(ok("/tmp/rho/uploads/0b5f/x")).toBe(true)
  // "/", home and its parents are never roots, even when a project was opened there.
  expect(ok("/home/me/.ssh")).toBe(false)
  expect(ok("/home/me")).toBe(false)
  expect(ok("/etc")).toBe(false)
  expect(ok("/home/me/code")).toBe(false)
  expect(ok("/home/me/code/application")).toBe(false)
  expect(ok("/home/me/code/app/../../.ssh")).toBe(false)
  expect(ok("/tmp/rho/uploads/../../../home/me/.ssh")).toBe(false)
  expect(ok("/tmp/rho")).toBe(false)
  expect(ok("code/app")).toBe(false)
  expect(ok("")).toBe(false)
  expect(
    directoryAllowed("C:\\Users\\me\\code\\app\\src", ["C:\\Users\\me\\code\\app", "C:\\"], { home: "C:\\Users\\me" }),
  ).toBe(true)
  expect(
    directoryAllowed("C:\\Users\\me\\.ssh", ["C:\\Users\\me\\code\\app", "C:\\", "C:\\Users\\me"], {
      home: "C:\\Users\\me",
    }),
  ).toBe(false)
})

test("a chat's folder is one folder directly inside <home>/OpenRho/Chats, never the folders above it", () => {
  const home = "/home/me"
  const ok = (dir: string) => chatFolderAllowed(dir, home)
  expect(ok("/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e")).toBe(true)
  expect(ok("/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e/")).toBe(true)
  // A name of any shape is a chat's own folder; only the way there decides here.
  expect(ok("/home/me/OpenRho/Chats/a b")).toBe(true)
  for (const dir of [
    "/home/me",
    "/home/me/OpenRho",
    "/home/me/OpenRho/Chats",
    "/home/me/OpenRho/Chats/",
    "/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e/notes",
    "/home/me/OpenRho/Chats/../2026-12-24-0f8c1d2e",
    "/home/me/OpenRho/Chats/./2026-12-24-0f8c1d2e/..",
    "/home/me/OpenRho/Chats/%2e%2e/2026-12-24-0f8c1d2e",
    "/home/other/OpenRho/Chats/2026-12-24-0f8c1d2e",
    "/home/me/OpenRho/Chats2/2026-12-24-0f8c1d2e",
    "OpenRho/Chats/2026-12-24-0f8c1d2e",
    "",
    "/home/me/OpenRho/Chats/2026-12-24-0f8c1d2e\0x",
  ])
    expect({ dir, allowed: ok(dir) }).toEqual({ dir, allowed: false })
  // A Windows path is judged with Windows rules, which only this host has when it is Windows.
  expect(chatFolderAllowed("C:\\Users\\me\\OpenRho\\Chats\\2026-12-24-0f8c1d2e", "C:\\Users\\me")).toBe(
    process.platform === "win32",
  )
  expect(chatFolderAllowed("C:\\Users\\me\\OpenRho\\Chats\\2026-12-24-0f8c1d2e", home)).toBe(false)
})

test("with single chats let in the list is shorter and never holds what the whole list or a phone's proof guards", () => {
  for (const [method, route] of CHAT_ROUTES) {
    const known = REMOTE_ROUTES.some(([m, r]) => r === route && (m === method || m === "ANY"))
    expect({ method, route, known }).toEqual({ method, route, known: true })
    expect({ method, route, proof: phoneRequired(method, route) }).toEqual({ method, route, proof: false })
  }
  for (const [method, route] of [
    ["POST", "/api/session"],
    ["DELETE", "/api/session/ses_1"],
    ["POST", "/api/session/ses_1/fork"],
    ["POST", "/api/session/ses_1/move"],
    ["POST", "/v1/sessions"],
    ["GET", "/api/guard"],
    ["DELETE", "/api/guard/grant/gra_1"],
    ["POST", "/api/experimental/key-door/send"],
  ])
    expect({ method, route, open: chatRouteAllowed(method, route) }).toEqual({ method, route, open: false })
})
