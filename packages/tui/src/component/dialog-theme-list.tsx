import { DialogSelect, type DialogSelectRef } from "../ui/dialog-select"
import { useThemes } from "../context/theme"
import { useDialog } from "../ui/dialog"
import { onCleanup } from "solid-js"

/** Our own colors by the names the app gives them, first in the list. */
export const OURS: Readonly<Record<string, { name: string; words?: string }>> = {
  rhobear: { name: "RHOBEAR" },
  violet: { name: "Violet" },
  graphite: { name: "Graphite" },
  pink: { name: "Pink" },
  clear: { name: "Clear colors", words: "stay apart if you mix up red and green" },
}

/** The program's colors from before ours, and one variation; the others keep the name they came with. */
const FORMER: Readonly<Record<string, string>> = { openrho: "original", "openrho-classic": "original, older" }

/** `onClose` returns to the caller, e.g. Settings, instead of closing every dialog. */
export function DialogThemeList(props: { onClose?: () => void }) {
  const themes = useThemes()
  const all = Object.keys(themes.all()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
  const options = [
    ...Object.entries(OURS).flatMap(([value, own]) =>
      all.includes(value) ? [{ title: own.name, description: own.words, value, category: "Ours" }] : [],
    ),
    ...all.flatMap((value) => (value in OURS ? [] : [{ title: FORMER[value] ?? value, value, category: "More" }])),
  ]
  const dialog = useDialog()
  let confirmed = false
  let ref: DialogSelectRef<string>
  const initial = themes.selected

  onCleanup(() => {
    if (!confirmed) themes.set(initial)
  })

  return (
    <DialogSelect
      title="Themes"
      searchInTitle
      titlePlaceholder="Search themes"
      options={options}
      current={initial}
      onCancel={props.onClose}
      onMove={(opt) => {
        themes.set(opt.value)
      }}
      onSelect={(opt) => {
        themes.set(opt.value)
        confirmed = true
        if (props.onClose) return props.onClose()
        dialog.clear()
      }}
      ref={(r) => {
        ref = r
      }}
      onFilter={(query) => {
        if (query.length === 0) {
          themes.set(initial)
          return
        }

        const first = ref.filtered[0]
        if (first) themes.set(first.value)
      }}
    />
  )
}
