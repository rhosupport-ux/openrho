/** @jsxImportSource @opentui/solid */
import { Plugin } from "@openrho/plugin/tui"
import { DialogPair } from "../../component/dialog-pair"
import { DialogSelect } from "../../ui/dialog-select"
import { DESKTOP, wayName, wayWords, type DesktopThing } from "./desktop-rows"

/** What Enter does on a row. The list is closed first: most commands are not reachable from behind it. */
export function go(context: Plugin.Context, thing: DesktopThing, open: (where: string) => void) {
  const { way } = thing

  if (way.type === "app") return open(way.where)
  context.ui.dialog.clear()
  if (way.type === "here") return context.ui.toast.show({ message: way.how })
  const reachable = () => context.keymap.commands().some((command) => command.id === way.id)
  // The commands of what lies below the list are back only after this key press is over.
  setTimeout(() => {
    if (reachable()) return context.keymap.dispatch(way.id)
    context.ui.toast.show({ message: `This needs an open chat. Open one, then type ${way.name}.` })
  })
}

function Desktop(props: { context: Plugin.Context }) {
  return (
    <DialogSelect<DesktopThing>
      title="Everything on the desktop, and where it is here"
      placeholder="Search"
      options={DESKTOP.map((thing) => ({
        title: thing.name,
        value: thing,
        category: thing.group,
        footer: wayName(thing.way),
        // What the desktop calls it finds it too.
        searchText: [thing.name, wayWords(thing)].join(" "),
        detail: wayWords(thing),
      }))}
      onSelect={(option) =>
        go(props.context, option.value, (where) =>
          props.context.ui.dialog.show(() => <DialogPair goal={`There: ${where}.`} />),
        )
      }
    />
  )
}

/** `/desktop`: the whole list of what the desktop has, and the way to each thing from here. */
export default Plugin.define({
  id: "openrho.places.desktop",
  setup(context) {
    context.ui.slot({
      append: "app",
      render() {
        context.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: "openrho.desktop",
              title: "Everything on the desktop, and where it is here",
              description: "Find anything the desktop app has",
              group: "Places",
              palette: true,
              slash: { name: "desktop", aliases: ["everything", "where"] },
              run() {
                context.ui.dialog.show(() => <Desktop context={context} />)
                context.ui.dialog.set({ size: "large" })
              },
            },
          ],
        }))

        return null
      },
    })
  },
})
