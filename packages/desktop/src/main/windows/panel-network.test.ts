import { expect, test } from "bun:test"
import type { OnBeforeRequestListenerDetails, Session } from "electron"
import { isHomeAddress, wirePanelNetwork } from "./panel-network"

const own = {
  lan: [
    { address: "203.0.113.5", family: "IPv4", cidr: "203.0.113.5/24", netmask: "", mac: "", internal: false },
    {
      address: "2a01:4f8:1:2::7",
      family: "IPv6",
      cidr: "2a01:4f8:1:2::7/64",
      netmask: "",
      mac: "",
      internal: false,
      scopeid: 0,
    },
  ],
} satisfies ReturnType<typeof import("node:os").networkInterfaces>

test("knows this computer and the home network in every form", () => {
  const home = [
    "0.0.0.0",
    "10.1.2.3",
    "100.111.1.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.31.0.1",
    "192.168.1.1",
    "239.1.1.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:192.168.1.1",
    "64:ff9b::c0a8:101",
    "2002:c0a8:101::1",
    "fd7a:115c:a1e0::1",
    "fe80::1",
    // Next to this computer's own addresses.
    "203.0.113.9",
    "2a01:4f8:1:2::99",
    "not an address",
  ]

  const out = [
    "1.1.1.1",
    "100.128.0.1",
    "172.32.0.1",
    "192.169.1.1",
    "2606:4700::1111",
    "2a01:4f8:1:3::1",
    "64:ff9b::808:808",
  ]

  expect(home.filter((address) => !isHomeAddress(address, own))).toEqual([])
  expect(out.filter((address) => isHomeAddress(address, own))).toEqual([])
})

type Frame = { url: string; parent: Frame | null }

type Details = Pick<OnBeforeRequestListenerDetails, "url" | "webContentsId" | "frame">

function network(names: Record<string, string[]>) {
  let listener: ((details: Details, callback: (response: { cancel?: boolean }) => void) => void) | undefined
  const asked: string[] = []

  // SAFETY: wirePanelNetwork uses only onBeforeRequest and resolveHost.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = {
    webRequest: { onBeforeRequest: (_filter: { urls: string[] }, next: typeof listener) => (listener = next) },
    resolveHost: async (host: string) => {
      asked.push(host)

      if (!names[host]) throw new Error("net::ERR_NAME_NOT_RESOLVED")

      return { endpoints: names[host].map((address) => ({ address, family: "ipv4" })) }
    },
  } as unknown as Session

  wirePanelNetwork(session, (address) => isHomeAddress(address, own))

  return {
    asked,
    passes: (url: string, frame: Frame | null, ...window: [undefined?]) =>
      new Promise<boolean>((resolve) =>
        // SAFETY: only `url`, `webContentsId` and the frame's `url` and `parent` are read.
        listener?.(
          { url, webContentsId: window.length ? undefined : 1, frame: frame as Details["frame"] },
          (response) => resolve(!response.cancel),
        ),
      ),
  }
}

const app = { url: "oc://renderer/index.html", parent: null }

const panel = { url: "about:srcdoc", parent: app }

const nested = { url: "https://widget.example/", parent: panel }

test("a panel reaches the internet, and nothing at home behind any name", async () => {
  const net = network({
    "api.example": ["1.1.1.1"],
    "home.example": ["192.168.1.1"],
    "both.example": ["1.1.1.1", "10.0.0.1"],
  })

  expect(await net.passes("https://api.example/x", panel)).toBe(true)
  expect(await net.passes("wss://api.example/x", nested)).toBe(true)
  expect(await net.passes("https://1.1.1.1/", panel)).toBe(true)

  for (const url of [
    "https://home.example/",
    "wss://home.example/",
    "https://both.example/",
    "https://unknown.example/",
  ])
    expect(await net.passes(url, panel)).toBe(false)
  expect(await net.passes("https://home.example/", nested)).toBe(false)
  expect(await net.passes("https://192.168.1.1/", panel)).toBe(false)
  expect(await net.passes("http://[::1]:4096/", panel)).toBe(false)
  // Its frame is gone by the time it is looked at.
  expect(await net.passes("https://home.example/", null)).toBe(false)
})

test("the app itself and the main process are not held", async () => {
  const net = network({})

  expect(await net.passes("http://127.0.0.1:4096/session", app)).toBe(true)
  expect(await net.passes("http://127.0.0.1:4096/session", null, undefined)).toBe(true)
  expect(net.asked).toEqual([])
})
