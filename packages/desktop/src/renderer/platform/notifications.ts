import type { Notice, NoticePresenter } from "@openrho/plugin/gui"
import type { Platform } from "@openrho/app/desktop"
import { openRhoMark } from "@openrho/app/openrho-mark"
import type { ElectronAPI } from "../api-types"

type DesktopNotifyAPI = Pick<
  ElectronAPI,
  "getWindowFocused" | "showWindow" | "setWindowFocus" | "showToast" | "dismissToast" | "onToastActivated"
>

const MAX_ACTIVE_NOTIFICATIONS = 40

// What a Windows toast's second line shows of a request, at most.
const DETAIL_LIMIT = 160

/** How long a presenter has to put a notice on the screen before the system shows it. */
const PRESENT_MS = 2_000

const activeNotifications = new Set<Notification>()

// What each Windows toast main posted for this window runs when clicked, by tag.
const toasts = new Map<string, () => void>()

export function createDesktopNotify(
  api: DesktopNotifyAPI,
  os?: "macos" | "windows" | "linux",
): Pick<Platform, "notify" | "dismissNotification" | "presentNotifications"> {
  const windows = os === "windows"
  let presenter: NoticePresenter | undefined
  // Offered to the presenter and not answered by it yet.
  const offered = new Set<{ readonly id: string; settled: boolean }>()

  // A plugin's fault costs no notice of the system's.
  const takeBack = (by: NoticePresenter | undefined, id: string) => {
    try {
      by?.dismiss(id)
    } catch (error) {
      console.warn("[notice] the add-on could not take a notice back", error)
    }
  }

  /** Whether that is the end of it: the presenter showed it, or the person answered it in the meantime. */
  const present = async (notice: Notice) => {
    const by = presenter

    if (!by) return
    const offer = { id: notice.id, settled: false }
    offered.add(offer)
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), PRESENT_MS)))
    const shown = await Promise.race([Promise.try(() => by.show(notice)).catch(() => false), late])
    clearTimeout(timer)
    offered.delete(offer)

    if (shown) return "shown by the add-on"
    // Never both: one that comes up after all goes again.
    takeBack(by, notice.id)

    return offer.settled ? "not shown, it was answered first" : undefined
  }

  if (windows) {
    api.onToastActivated((tag) => {
      const onClick = toasts.get(tag)
      toasts.delete(tag)
      onClick?.()
    })
  }

  return {
    notify: async (title, description, onClick, options) => {
      const focused = await api.getWindowFocused().catch(() => document.hasFocus())

      // Which way each notice went, without its words or its server: a notice nobody saw is found in the log.
      const told = (way: string) => console.info(`[notice] ${options?.tag?.split("\0").at(-1) ?? "no tag"}: ${way}`)

      if (focused && !options?.inFront) return told("not shown, the window is in front")

      const presented = await present({
        id: options?.tag ?? crypto.randomUUID(),
        title,
        message: description,
        detail: clip(options?.detail),
        asks: options?.asks ?? false,
        open: () => {
          void Promise.all([api.showWindow(), api.setWindowFocus()])
          onClick?.()
        },
      })

      if (presented) return told(presented)

      told(presenter ? "the add-on did not show it, so the computer does" : "shown by the computer")

      // On Windows a tagged notification is a toast main posts, so a repeat replaces it and an answer takes it back.
      if (windows && options?.tag) {
        remember(options.tag, onClick ?? (() => {}))
        const body = [description, clip(options.detail)].filter(Boolean).join("\n")

        return api.showToast({ tag: options.tag, title, body }).catch(() => undefined)
      }

      const notification = new Notification(title, {
        body: description ?? "",
        icon: openRhoMark,
        silent: true,
      })

      if (activeNotifications.size >= MAX_ACTIVE_NOTIFICATIONS) {
        const oldest = activeNotifications.values().next().value

        if (oldest) activeNotifications.delete(oldest)
      }

      activeNotifications.add(notification)

      const release = () => {
        activeNotifications.delete(notification)
        notification.onclick = null
        notification.onclose = null
        notification.onerror = null
      }

      notification.onclose = release
      notification.onerror = release

      notification.onclick = () => {
        release()
        void Promise.all([api.showWindow(), api.setWindowFocus()])
        onClick?.()
        notification.close()
      }
    },
    // Main holds the toasts, also ones this page posted before a reload or another window posted.
    dismissNotification: (tag) => {
      offered.forEach((offer) => offer.id === tag && (offer.settled = true))
      takeBack(presenter, tag)

      if (!windows) return
      toasts.delete(tag)
      void api.dismissToast(tag).catch(() => undefined)
    },
    presentNotifications: (next) => {
      presenter = next

      return () => {
        if (presenter === next) presenter = undefined
      }
    },
  }
}

function remember(tag: string, onClick: () => void) {
  toasts.delete(tag)

  if (toasts.size >= MAX_ACTIVE_NOTIFICATIONS) {
    const oldest = toasts.keys().next().value

    if (oldest !== undefined) toasts.delete(oldest)
  }

  toasts.set(tag, onClick)
}

function clip(value: string | undefined) {
  const text = value?.split(/\s+/).filter(Boolean).join(" ")

  if (!text || text.length <= DETAIL_LIMIT) return text

  return `${text.slice(0, DETAIL_LIMIT - 1)}…`
}
