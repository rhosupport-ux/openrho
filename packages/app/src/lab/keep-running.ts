import type { KeepServer, Moved } from "@/openrho/keep-running/model"

/** Which made-up account the lab plays: no server, one that can take the chat, or a chat that already moved. */
export type LabKeep = "none" | "ready" | "going" | "there" | "nobody" | "stopped" | "waiting" | "returned"

const SERVER = { id: "22222222-2222-4222-8222-222222222222", name: "Studio server" }
const servers: KeepServer[] = [{ ...SERVER, state: "ready", endsAt: "2027-01-24T10:00:00.000Z" }]

const moved = (story: LabKeep): Moved[] => {
  // SAFETY: a made-up id in the form the engine gives.
  const base = { sessionID: "ses_lab" as Moved["sessionID"], machine: SERVER }

  if (story === "going")
    return [{ ...base, step: "held", want: "go", bytes: { done: 31_000_000, all: 84_000_000 } } as Moved]
  if (story === "there") return [{ ...base, step: "there", copied: Date.parse("2026-12-24T14:10:00.000Z") } as Moved]
  if (story === "nobody")
    return [{ ...base, step: "returning", want: "back", error: "Studio server does not answer (503)" } as Moved]
  if (story === "stopped")
    return [{ ...base, step: "returning", error: "The folder “shop” is not where it was", stopped: true } as Moved]
  if (story === "waiting") return [{ ...base, step: "there", want: "back", busy: ["working"] } as Moved]
  if (story !== "returned") return []
  return [
    {
      ...base,
      step: "home",
      brought: {
        beside: [{ path: "prices.csv", as: "prices (from Studio server).csv" }],
        refused: [],
        unfit: [],
        branch: "main",
        branches: ["shorter-report"],
        removed: ["old/prices-2025.csv"],
        replaced: 4,
        kept: "/Users/alex/.openrho/keep-running/kept-1",
        stayed: ["out/report.pdf"],
        paused: ["Weekly summary"],
      },
    } as Moved,
  ]
}

/** What this computer's engine answers about chats that move. Nothing moves in the lab. */
export function keepRunning(route: string, story: LabKeep) {
  if (route === "keep-running") return moved(story)
  if (route === "keep-running/servers") return story === "none" ? [] : servers
  return {
    folder: "/Users/alex/work/openrho",
    files: 214,
    bytes: 84_000_000,
    keys: [".env", "deploy/id_ed25519"],
    left: [
      { path: "node_modules", why: "made-again" },
      { path: "assets/film.mov", why: "link-outside" },
    ],
    helpers: 2,
    timers: [
      { name: "Morning mail", command: false },
      { name: "Nightly build", command: true },
    ],
    busy: [],
  }
}
