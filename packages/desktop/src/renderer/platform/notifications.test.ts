import { afterEach, describe, expect, test } from "bun:test"
import type { Notice } from "@openrho/plugin/gui"
import { createDesktopNotify } from "./notifications"

const originalNotification = globalThis.Notification

const created: FakeNotification[] = []

const events: string[] = []

class FakeNotification extends EventTarget implements Notification {
  static readonly permission: NotificationPermission = "granted"

  static async requestPermission(): Promise<NotificationPermission> {
    return "granted"
  }

  onclick: ((this: Notification, ev: Event) => void) | null = null
  onclose: ((this: Notification, ev: Event) => void) | null = null
  onerror: ((this: Notification, ev: Event) => void) | null = null
  onshow: ((this: Notification, ev: Event) => void) | null = null

  readonly body: string
  readonly data = null
  readonly dir: NotificationDirection = "auto"
  readonly icon: string
  readonly lang = ""
  readonly silent: boolean | null
  readonly tag = ""
  readonly title: string

  constructor(title: string, options?: NotificationOptions) {
    super()
    this.title = title
    this.body = options?.body ?? ""
    this.icon = options?.icon ?? ""
    this.silent = options?.silent ?? null
    events.push(`created:${title}:${this.body}`)
    created.push(this)
  }

  close() {
    events.push("notification.close")
    this.onclose?.call(this, new Event("close"))
  }
}

// The calls main gets, and the toast activation it would send back.
const activations: Array<(tag: string) => void> = []

const api = {
  getWindowFocused: async () => false,
  showWindow: async () => {},
  setWindowFocus: async () => {},
  showToast: async (toast: { tag: string; title: string; body: string }) => {
    events.push(`api.showToast:${toast.tag}:${toast.title}:${toast.body}`)
  },
  dismissToast: async (tag: string) => {
    events.push(`api.dismissToast:${tag}`)
  },
  onToastActivated: (cb: (tag: string) => void) => {
    activations.push(cb)

    return () => {}
  },
}

afterEach(() => {
  activations.length = 0
  created.length = 0
  events.length = 0
  globalThis.Notification = originalNotification
})

describe("desktop notifications", () => {
  test("shows and focuses the window on click, runs the callback, and closes the notification", async () => {
    globalThis.Notification = FakeNotification

    const notify = createDesktopNotify({
      ...api,
      showWindow: async () => {
        events.push("api.showWindow")
      },
      setWindowFocus: async () => {
        events.push("api.setWindowFocus")
      },
    }).notify

    await notify("Response ready", "Refactor auth flow", () => {
      events.push("session.select")
    })

    const notification = created[0]
    expect(notification).toBeDefined()

    notification?.onclick?.call(notification, new Event("click"))

    expect(events).toEqual([
      "created:Response ready:Refactor auth flow",
      "api.showWindow",
      "api.setWindowFocus",
      "session.select",
      "notification.close",
    ])
    expect(notification?.onclick).toBeNull()
    expect(notification?.onclose).toBeNull()
    expect(notification?.onerror).toBeNull()
  })

  test.each([{ event: "close" as const }, { event: "error" as const }])(
    "releases the Notification handlers when $event fires without a click",
    async ({ event }) => {
      globalThis.Notification = FakeNotification

      const notify = createDesktopNotify(api).notify

      await notify("Session error")

      const notification = created[0]
      expect(notification).toBeDefined()

      if (event === "close") {
        notification?.onclose?.call(notification, new Event("close"))
      } else {
        notification?.onerror?.call(notification, new Event("error"))
      }

      expect(notification?.onclick).toBeNull()
      expect(notification?.onclose).toBeNull()
      expect(notification?.onerror).toBeNull()
    },
  )

  test("suppresses desktop notifications while the window is already focused, unless the person asked to see one", async () => {
    globalThis.Notification = FakeNotification

    const notify = createDesktopNotify({ ...api, getWindowFocused: async () => true }).notify

    await notify("Response ready", "Active session")
    expect(events).toEqual([])
    expect(created).toEqual([])

    await notify("Rho", "A try", undefined, { inFront: true })
    expect(events).toEqual(["created:Rho:A try"])
  })

  test("on windows a tagged notification is a toast main posts, with its detail line; a click runs the callback and an answer takes it back, also one another window posted", async () => {
    const desktop = createDesktopNotify(api, "windows")
    const tag = "server\0request:per_1"

    await desktop.notify("Permission required", "Fix login", () => events.push("session.select"), {
      tag,
      detail: "bash:  git   push",
    })
    activations.forEach((activate) => activate(tag))
    await desktop.notify("Permission required", "Fix login", undefined, { tag, detail: "bash: git status" })
    desktop.dismissNotification?.(tag)
    desktop.dismissNotification?.("server\0session:ses_9")

    expect(events).toEqual([
      "api.showToast:server\0request:per_1:Permission required:Fix login\nbash: git push",
      "session.select",
      "api.showToast:server\0request:per_1:Permission required:Fix login\nbash: git status",
      "api.dismissToast:server\0request:per_1",
      "api.dismissToast:server\0session:ses_9",
    ])
    expect(created).toEqual([])
  })

  test("a presenter shows a notice in the system's place, opens it, and is told when it is answered", async () => {
    const desktop = createDesktopNotify(api, "windows")
    const shown: Notice[] = []

    const stop = desktop.presentNotifications?.({
      show: async (notice) => shown.push(notice) > 0,
      dismiss: (id) => events.push(`presenter.dismiss:${id}`),
    })

    await desktop.notify("Permission required", "Fix login", () => events.push("session.select"), {
      tag: "server\0request:per_1",
      detail: "bash:  git   push",
      asks: true,
    })
    expect(events).toEqual([])
    expect(shown).toMatchObject([
      {
        id: "server\0request:per_1",
        title: "Permission required",
        message: "Fix login",
        detail: "bash: git push",
        asks: true,
      },
    ])
    shown[0]?.open()
    desktop.dismissNotification?.("server\0request:per_1")
    expect(events).toEqual([
      "session.select",
      "presenter.dismiss:server\0request:per_1",
      "api.dismissToast:server\0request:per_1",
    ])

    stop?.()
    await desktop.notify("Response ready", "Fix login", undefined, { tag: "server\0session:ses_1" })
    expect(events.at(-1)).toBe("api.showToast:server\0session:ses_1:Response ready:Fix login")
  })

  test("a notice a presenter refuses, or fails or forgets to show, is shown by the system", async () => {
    const desktop = createDesktopNotify(api, "windows")

    const answers: Array<() => Promise<boolean>> = [
      async () => false,
      () => Promise.reject(new Error("gone")),
      () => new Promise(() => {}),
    ]

    for (const show of answers) {
      const stop = desktop.presentNotifications?.({ show, dismiss: () => {} })
      await desktop.notify("Response ready", "Fix login", undefined, { tag: "server\0session:ses_1" })
      stop?.()
    }

    expect(events).toEqual(Array(3).fill("api.showToast:server\0session:ses_1:Response ready:Fix login"))
  })

  test("a presenter that throws on taking a notice back does not cost the system's notice", async () => {
    const desktop = createDesktopNotify(api, "windows")

    const dismiss = () => {
      throw new Error("gone")
    }

    desktop.presentNotifications?.({ show: () => Promise.reject(new Error("gone")), dismiss })
    await desktop.notify("Response ready", "Fix login", undefined, { tag: "server\0session:ses_1" })
    desktop.dismissNotification?.("server\0session:ses_1")

    expect(events).toEqual([
      "api.showToast:server\0session:ses_1:Response ready:Fix login",
      "api.dismissToast:server\0session:ses_1",
    ])
  })

  test("a notice answered while the presenter is still silent is not shown afterwards", async () => {
    const desktop = createDesktopNotify(api, "windows")
    desktop.presentNotifications?.({ show: () => new Promise(() => {}), dismiss: () => {} })
    const tag = "server\0request:per_1"
    const first = desktop.notify("Permission required", "Fix login", undefined, { tag })
    await Promise.resolve()
    await Promise.resolve()
    desktop.dismissNotification?.(tag)
    await first
    expect(events).toEqual([`api.dismissToast:${tag}`])

    await desktop.notify("Permission required", "Again", undefined, { tag })
    expect(events.at(-1)).toBe(`api.showToast:${tag}:Permission required:Again`)
  })

  test("the log says which way a notice went, without its words", async () => {
    const lines: string[] = []
    const info = console.info
    console.info = (line: string) => void lines.push(line)

    try {
      const desktop = createDesktopNotify(api, "windows")
      await desktop.notify("Needs your yes", "Secret plans", undefined, { tag: "server\0session:a" })
      desktop.presentNotifications?.({ show: async () => true, dismiss: () => {} })
      await desktop.notify("Needs your yes", "Secret plans", undefined, { tag: "server\0session:b" })
      desktop.presentNotifications?.({ show: async () => false, dismiss: () => {} })
      await desktop.notify("Needs your yes", "Secret plans", undefined, { tag: "server\0session:c" })
    } finally {
      console.info = info
    }

    expect(lines).toEqual([
      "[notice] session:a: shown by the computer",
      "[notice] session:b: shown by the add-on",
      "[notice] session:c: the add-on did not show it, so the computer does",
    ])
  })

  test("an older presenter's end leaves the newer one in place", async () => {
    const desktop = createDesktopNotify(api, "windows")
    const seen: string[] = []

    const presenter = (name: string) => ({ show: async () => seen.push(name) > 0, dismiss: () => {} })
    const first = desktop.presentNotifications?.(presenter("first"))
    desktop.presentNotifications?.(presenter("second"))
    first?.()
    await desktop.notify("Response ready", "Fix login")
    expect(seen).toEqual(["second"])
  })

  test("on macos a tagged notification stays a page notification", async () => {
    globalThis.Notification = FakeNotification

    await createDesktopNotify(api, "macos").notify("Response ready", "Fix login", undefined, {
      tag: "server\0session:ses_1",
    })
    createDesktopNotify(api, "macos").dismissNotification?.("server\0session:ses_1")

    expect(events).toEqual(["created:Response ready:Fix login"])
  })
})
