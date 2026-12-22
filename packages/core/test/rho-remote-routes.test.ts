import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { directoryAllowed, REMOTE_ROUTES, REMOTE_ROUTES_SHA256, remoteRouteAllowed, uploadAllowed } from "../src/rho/remote-routes"

test("the list is the cloud's final one (rhobear-builds#537 at 3d1e6c8): 55 routes, no machine-wide file routes", () => {
  expect(REMOTE_ROUTES.length).toBe(55)
  expect(REMOTE_ROUTES_SHA256).toBe("ad1ef3fefb2b2e4ce9f1744ebd597ecc354a099eadba7f72ed7162c523bc5206")
  for (const method of ["GET", "POST"]) for (const path of ["/api/experimental/machine/file/list", "/api/experimental/machine/file/read", "/api/experimental/machine/file/ticket"]) {
    expect(remoteRouteAllowed(method, path)).toBe(false)
  }
})

test("the route list is the one the cloud relay pins (sha256 of JSON.stringify(routes), same value in rhobear-builds)", () => {
  expect(createHash("sha256").update(JSON.stringify(REMOTE_ROUTES)).digest("hex")).toBe(REMOTE_ROUTES_SHA256)
})

test("every native route in the list is a real OpenRho route with that method", () => {
  const openapi = JSON.parse(readFileSync(join(import.meta.dir, "../../protocol/openapi.json"), "utf8")) as {
    paths: Record<string, Record<string, unknown>>
  }
  for (const [method, pattern] of REMOTE_ROUTES) {
    if (!pattern.startsWith("/api/")) continue
    const path = pattern.replace(/:([A-Za-z]+)/g, "{$1}")
    expect({ route: `${method} ${pattern}`, found: Boolean(openapi.paths[path]?.[method.toLowerCase()]) }).toEqual({ route: `${method} ${pattern}`, found: true })
  }
})

test("the phone's sessions, messages, events, models, files and voice are allowed", () => {
  for (const [method, path] of [
    ["GET", "/v1/health"], ["POST", "/v1/sessions"], ["GET", "/v1/sessions/openrho:ses_1/events"],
    ["GET", "/api/info"], ["GET", "/api/event"], ["GET", "/api/session"], ["POST", "/api/session"],
    ["GET", "/api/session/ses_1/message"], ["POST", "/api/session/ses_1/prompt"], ["POST", "/api/session/ses_1/interrupt"],
    ["POST", "/api/session/ses_1/permission/per_1/reply"], ["GET", "/api/model"], ["GET", "/api/fs/read/src/a b.ts"],
    ["POST", "/api/experimental/fs/write"], ["GET", "/api/experimental/media/abc123"], ["POST", "/api/experimental/voice/session"],
  ] as const) expect({ method, path, allowed: remoteRouteAllowed(method, path) }).toEqual({ method, path, allowed: true })
})

test("the phone may list this computer's projects, read-only; changing them, providers and skills stay local", () => {
  expect(remoteRouteAllowed("GET", "/api/project")).toBe(true)
  expect(remoteRouteAllowed("PATCH", "/api/project")).toBe(false)
  expect(remoteRouteAllowed("GET", "/api/provider")).toBe(false)
  expect(remoteRouteAllowed("GET", "/api/skill")).toBe(false)
})

test("terminals, shells, pairing, credentials, integrations, config, push and MCP stay local-only", () => {
  for (const [method, path] of [
    ["GET", "/api/shell"], ["POST", "/api/shell"], ["POST", "/api/session/ses_1/shell"], ["POST", "/api/experimental/session/ses_1/terminal"],
    ["GET", "/api/pty"], ["GET", "/v1/terminals"], ["POST", "/api/experimental/machine/pair"], ["GET", "/api/credential"],
    ["POST", "/api/integration/rhobear/connect/oauth"], ["GET", "/api/config"], ["POST", "/api/experimental/push"],
    ["GET", "/api/mcp"], ["PUT", "/api/session/ses_1/environment"], ["GET", "/api/experimental/rhobear/remote"],
    ["DELETE", "/api/info"], ["PUT", "/api/model"], ["GET", "/"], ["GET", "/api"],
  ] as const) expect({ method, path, allowed: remoteRouteAllowed(method, path) }).toEqual({ method, path, allowed: false })
})

test("a path that walks out of its route or hides a slash is refused", () => {
  for (const path of [
    "/api/session/../shell", "/api/session/ses_1/../../shell", "/api/session/%2e%2e/shell", "/api/session/ses_1%2Fshell/prompt",
    "/api/fs/read/../../etc/passwd", "/api/fs/read/a/%2e%2e/%2e%2e/b", "//api/info", "/api//session", "/api/session/", "/api/info/",
    "/api/session/ses_1\\..\\shell", "/api/%69nfo",
  ]) expect({ path, allowed: remoteRouteAllowed("GET", path) || remoteRouteAllowed("POST", path) }).toEqual({ path, allowed: false })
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
  expect(uploadAllowed("C:\\Users\\me\\AppData\\Local\\Temp\\openrho\\uploads\\a\\b.jpg", "C:\\Users\\me\\AppData\\Local\\Temp\\openrho")).toBe(true)
  expect(uploadAllowed("C:\\Users\\me\\AppData\\Local\\Temp\\openrho\\uploads\\..\\..\\x", "C:\\Users\\me\\AppData\\Local\\Temp\\openrho")).toBe(false)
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
  expect(directoryAllowed("C:\\Users\\me\\code\\app\\src", ["C:\\Users\\me\\code\\app", "C:\\"], { home: "C:\\Users\\me" })).toBe(true)
  expect(directoryAllowed("C:\\Users\\me\\.ssh", ["C:\\Users\\me\\code\\app", "C:\\", "C:\\Users\\me"], { home: "C:\\Users\\me" })).toBe(false)
})

