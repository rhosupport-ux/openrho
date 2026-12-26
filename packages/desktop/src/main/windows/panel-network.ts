import { BlockList, isIP } from "node:net"
import { networkInterfaces } from "node:os"
import type { Session } from "electron"

// Unspecified, private, carrier-grade NAT (Tailscale), loopback, link-local, special use, and everything from multicast up.
const HOME_IPV4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
]

// Loopback, tunnels that carry an IPv4 address, unique local, link-local, site-local, multicast.
const HOME_IPV6: readonly (readonly [string, number])[] = [
  ["::", 127],
  ["64:ff9b:1::", 48],
  ["2001::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
]

/** Whether an address is this computer's or on a network of its own, in any form it can be written in. */
export function isHomeAddress(address: string, own = networkInterfaces()) {
  const family = isIP(address)

  if (!family) return true

  const home = new BlockList()

  HOME_IPV4.forEach(([net, bits]) => {
    home.addSubnet(net, bits, "ipv4")
    home.addSubnet(`::ffff:${net}`, 96 + bits, "ipv6")
    home.addSubnet(`64:ff9b::${net}`, 96 + bits, "ipv6")
  })
  HOME_IPV6.forEach(([net, bits]) => home.addSubnet(net, bits, "ipv6"))
  // With IPv6 the devices at home have public addresses too: the ones next to this computer's own.
  Object.values(own)
    .flatMap((list) => list ?? [])
    .forEach((item) => {
      const bits = Number(item.cidr?.split("/")[1])

      if (item.family === "IPv4") return home.addSubnet(item.address, bits || 32, "ipv4")
      home.addSubnet(item.address, Math.min(bits || 64, 64), "ipv6")
    })

  return home.check(address, family === 6 ? "ipv6" : "ipv4")
}

type Frame = { readonly url: string; readonly parent: Frame | null }

/** A connector's live panel is the one frame whose page stands in the app's own document; its frames belong to it. */
const inPanel = (frame: Frame): boolean =>
  frame.url === "about:srcdoc" || (frame.parent !== null && inPanel(frame.parent))

/**
 * Keeps a connector's live panel out of this computer and the home network. The panel's policy
 * (packages/session-ui/src/tools/mcp-app.ts) goes by name, and a public name can point at a home address, so each
 * request of a panel is held until its name is resolved, and let go only if every address is out on the internet. A
 * redirect is a request of its own. A name that does not resolve goes nowhere. The browser looks the name up once more to
 * connect, so one that changes its address in between gets through that once.
 */
export function wirePanelNetwork(session: Pick<Session, "webRequest" | "resolveHost">, home = isHomeAddress) {
  const outside = async (url: string) => {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "")

    if (isIP(host)) return !home(host)
    const { endpoints } = await session.resolveHost(host)

    return endpoints.length > 0 && endpoints.every((endpoint) => !home(endpoint.address))
  }

  session.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (details, callback) => {
      // Without a window it is the main process's own. A window's request whose frame is already gone may be a panel's.
      if (details.webContentsId === undefined || (details.frame && !inPanel(details.frame))) return callback({})
      outside(details.url).then(
        (ok) => callback({ cancel: !ok }),
        () => callback({ cancel: true }),
      )
    },
  )
}
