import { describe, expect, test } from "bun:test"
import path from "node:path"
// The client's own service fixture: a fake service that records the environment it started with.
import { serviceFixture } from "../../../../client/test/fixture/service-fixture"
import { accelerate } from "../../../../client/test/fixture/service-timing"
import { Service } from "../../../../client/src/promise/service"
import { matchesVersion } from "../../../../client/src/service-version"
// Desktop does not depend on @opencode/util; read the CLI brand from its source.
import { cliName } from "../../../../util/src/brand"
import { localServiceFile, releaseOnQuit, serviceEnv, serviceFile, serviceStart } from "./service-launch"

describe("localServiceFile", () => {
  // A fresh OpenRho desktop timed out "waiting for the background service to start": the rho CLI registers under
  // <state>/rho/ while Desktop looked under <state>/opencode/.
  test("is where the rho CLI registers its local service", () => {
    expect(localServiceFile("/state")).toBe(path.join("/state", cliName, "service-local.json"))
  })
})

describe("serviceEnv", () => {
  // Gateway only: OpenRho chats run on the RHOBEAR catalog, so a fresh install must not default to
  // OpenCode's signed-out free models (Big Pickle), which go straight to OpenCode. That the service honours the switch
  // is core's own test (core/test/model-free.test.ts, both catalogs); here, that the app sets it.
  test("turns OpenCode's signed-out free models off", () => {
    expect(serviceEnv.OPENCODE_DISABLE_FREE_MODELS).toBe("1")
  })
})

describe("serviceFile", () => {
  const home = "/home/me"
  test("the local channel reads the rho registration under XDG_STATE_HOME, else ~/.local/state", () => {
    expect(serviceFile({ OPENCODE_DESKTOP_SERVER_CHANNEL: "local", XDG_STATE_HOME: "/xdg" }, home, false)).toBe(
      path.join("/xdg", cliName, "service-local.json"),
    )
    expect(serviceFile({ OPENCODE_DESKTOP_SERVER_CHANNEL: "local" }, home, false)).toBe(
      path.join(home, ".local", "state", cliName, "service-local.json"),
    )
  })
  test("other channels use the client's default; a reused dev service uses its named file", () => {
    expect(serviceFile({}, home, false)).toBeUndefined()
    expect(serviceFile({ OPENCODE_DESKTOP_REUSE_SERVICE_FILE: "/dev.json" }, home, true)).toBe("/dev.json")
    expect(serviceFile({}, home, true)).toBeUndefined()
  })
})

describe("serviceStart", () => {
  const onStart = () => {}
  // What Desktop hands Service.ensure; the client merges env over the inherited environment (service-contender.ts).

  test("starts the service with free models off", () => {
    const { version, ...options } = serviceStart({
      file: "/f",
      version: "1.0.0",
      cli: ["rho"],
      isolated: false,
      onStart,
    })

    expect(options).toEqual({
      file: "/f",
      env: serviceEnv,
      command: ["rho", "serve", "--service"],
      onStart,
    })
    expect(version).toBeFunction()
  })
  // Another RHOBEAR program (the CLI, the orb) may have started a newer service: Desktop uses it rather than putting
  // its older server on that service's database, and replaces only an older one.
  test("uses a service as new as its own CLI or newer, and replaces only an older one", () => {
    const options = serviceStart({ file: "/f", version: "2.4.5", cli: ["rho"], isolated: false, onStart })
    const accepts = (version: string) => matchesVersion(version, options)

    expect(["2.4.4", "2.4.5", "2.10.0", "0.0.0-dev-1"].map(accepts)).toEqual([false, true, true, true])
  })
  // What the started process really gets: free models off, on top of the inherited environment (PATH, HOME).
  test("the service it starts has free models off and keeps the inherited environment", async () => {
    await using fixture = await serviceFixture()
    const options = serviceStart({ file: fixture.registration, version: "test", cli: [], isolated: false, onStart })
    await accelerate(Service.ensure)({ ...options, command: fixture.command("environment") })
    fixture.track((await Bun.file(fixture.registration).json()).pid)
    expect(await Bun.file(fixture.registration + ".desktop-env").json()).toEqual({
      OPENCODE_DISABLE_FREE_MODELS: "1",
      PATH: process.env.PATH,
      HOME: process.env.HOME,
    })
  })
  test("an isolated service binds its fixed port on every interface", () => {
    expect(
      serviceStart({ file: undefined, version: undefined, cli: ["bun", "cli"], isolated: true, onStart }).command,
    ).toEqual(["bun", "cli", "serve", "--service", "--hostname", "0.0.0.0", "--port", String(0x0c0c)])
  })
})

// One service serves every RHOBEAR program, so Desktop's quit can't end it outright. Desktop hands each service it
// starts a key, and its quit releases the service with that key: the service ends once nothing uses it. A service
// another program started (or that won the start race against Desktop's) has another key and refuses it.
describe("releaseOnQuit", () => {
  const input = { url: "http://127.0.0.1:4096", headers: { authorization: "Basic x" }, key: "starter-key" }

  test("sends the key to the service Desktop is connected to, and is done when the service takes it", async () => {
    const sent: { url: string; init: RequestInit }[] = []

    const send = async (url: URL, init: RequestInit) => {
      sent.push({ url: String(url), init })

      return Response.json({ released: true })
    }

    expect(await releaseOnQuit({ ...input, send })).toBe(true)
    expect(sent.map(({ url, init }) => ({ url, body: init.body, headers: init.headers }))).toEqual([
      {
        url: "http://127.0.0.1:4096/api/service/release",
        body: JSON.stringify({ key: "starter-key" }),
        headers: { authorization: "Basic x", "content-type": "application/json" },
      },
    ])
  })

  // Each of these leaves the service running, to end itself once idle; nothing else is done to it.
  test("anything but the service taking the release leaves it running", async () => {
    const answers = [
      async () => Response.json({ released: false }),
      async () => Response.json({ message: "boom" }, { status: 500 }),
      async () => new Response("", { status: 401 }),
      async () => new Response("not json"),
      async () => Response.json({ released: "yes" }),
      async (): Promise<Response> => {
        throw new TypeError("fetch failed")
      },
    ]

    for (const send of answers) expect(await releaseOnQuit({ ...input, send })).toBe(false)
  })

  test("a service that does not answer in time is left running", async () => {
    const send = (_url: URL, init: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError"))),
      )

    expect(await releaseOnQuit({ ...input, send, timeout: 20 })).toBe(false)
  })
})

describe("serviceStart's release key", () => {
  test("the service Desktop starts gets the key, beside the rest of its environment", () => {
    const options = serviceStart({
      file: undefined,
      version: undefined,
      cli: ["rho"],
      isolated: false,
      onStart: undefined,
      releaseKey: "starter-key",
    })

    expect(options.env).toEqual({ ...serviceEnv, OPENCODE_SERVICE_RELEASE_KEY: "starter-key" })
  })
})
