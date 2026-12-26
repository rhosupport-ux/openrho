import { createSignal, untrack } from "solid-js"
import type { Cleanup, Voice, VoiceBox, VoiceListening } from "@openrho/plugin/gui"

/** A question box as the app offers it. `drop` stops a listening only while it is still that starter's. */
export type AppVoiceBox = Omit<VoiceBox, "cancel"> & { drop(by: VoiceListening): void }

/** What a plugin may use of the app's reader. */
export type AppReader = {
  playing(): string | undefined
  sounding(): boolean
  level(): number
  read(key: string, text: string): Promise<boolean>
  stop(): void
}

/** Joins the app's question boxes and its reader to the plugins that talk with the person. */
export function createVoiceHost() {
  const [boxes, setBoxes] = createSignal<readonly AppVoiceBox[]>([])
  const [reader, setReader] = createSignal<AppReader>()

  return {
    /** A question box that can listen is mounted; returns its removal. */
    show(box: AppVoiceBox) {
      setBoxes((list) => [...list, box])

      return () => void setBoxes((list) => list.filter((other) => other !== box))
    },
    /** The window's reader is ready; returns its removal. */
    connect(value: AppReader) {
      setReader(() => value)

      return () => void setReader(undefined)
    },
    forPlugin(plugin: string, register: (fn: Cleanup) => Cleanup): Voice {
      const prefix = `${plugin}:`
      const views = new WeakMap<AppVoiceBox, VoiceBox>()
      let started: { box: AppVoiceBox; by: VoiceListening } | undefined
      let gone = false

      const reading = () => {
        const key = reader()?.playing()

        return key?.startsWith(prefix) ? key.slice(prefix.length) : undefined
      }

      const cancel = () => {
        started?.box.drop(started.by)
        started = undefined
      }

      const stop = () => {
        if (untrack(reading) !== undefined) untrack(reader)?.stop()
      }

      const view = (box: AppVoiceBox): VoiceBox => {
        const existing = views.get(box)

        if (existing) return existing
        const { drop: _drop, ...shared } = box

        const made: VoiceBox = {
          ...shared,
          listen(by) {
            if (gone) return
            started = { box, by }
            box.listen(by)
          },
          cancel() {
            if (started?.box === box) cancel()
          },
        }

        views.set(box, made)

        return made
      }

      register(() => {
        gone = true
        cancel()
        stop()
      })

      return {
        box() {
          const box = boxes().findLast((other) => other.visible())

          return box && view(box)
        },
        read: async (key, text) => (gone ? false : (untrack(reader)?.read(`${prefix}${key}`, text) ?? false)),
        stop,
        reading,
        sounding: () => reading() !== undefined && !!reader()?.sounding(),
        level: () => (reading() === undefined ? 0 : (reader()?.level() ?? 0)),
      }
    },
  }
}

export type VoiceHost = ReturnType<typeof createVoiceHost>
