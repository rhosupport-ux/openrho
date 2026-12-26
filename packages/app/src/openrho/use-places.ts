import { useNavigate } from "@solidjs/router"
import { createMemo } from "solid-js"
import { useOptionalJobSource } from "@/jobs/source"
import { families } from "@/marketplace/plugins-model"
import { useLanguage } from "@/runtime/i18n/language"
import { useLayout } from "@/shell/state/layout"
import { askList } from "@/terminals/commands"
import { useChatSide } from "./chat-side"
import { goTo } from "./go"
import { panelPlace, type Panel } from "./panel-model"
import { placesOn, type PlaceID } from "./places"
import { waitingPulls } from "./pulls"
import { useOptionalQuestionSource } from "./questions/source"
import { MARKS } from "./tools/marks"
import { COMPUTER, SCREENS, type RoomID } from "./tools/model"

export type OpenRhoPlace = {
  /** A place, or one of the rooms of Tools, listed under the places so it is one press away. */
  readonly id: PlaceID | `room:${RoomID}`
  readonly name: string
  readonly sign?: string
  readonly waits: boolean
  readonly count: () => number | undefined
  readonly current: () => boolean
  readonly open: () => void
}

/** The places of the side the window is on, each with its number, whether it is open, and how to open it. */
export function usePlaces(props: { panel?: Panel; navigate: (panel: Panel) => void; close: () => void }) {
  const language = useLanguage()
  const jobs = useOptionalJobSource()
  const questions = useOptionalQuestionSource()
  const layout = useLayout()
  const navigate = useNavigate()
  const side = useChatSide()

  const counts: Partial<Record<PlaceID, () => number | undefined>> = {
    running: () => jobs?.entries().filter((entry) => entry.row.status === "running").length,
    questions: () => questions?.entries().waiting.filter((entry) => entry.row.state === "open").length,
    pulls: waitingPulls,
  }

  const current = (id: PlaceID) => {
    // A page and not a panel: its terminals keep running, and keep their size, under a panel.
    if (id === "terminals") return !props.panel && layout.route().type === "terminals"

    return !!props.panel && panelPlace(props.panel) === panelPlace(id)
  }

  const open = (id: PlaceID) => {
    if (id === "terminals") {
      props.close()
      askList()

      return navigate("/terminals")
    }

    if (id === "running") jobs?.showAll()
    props.navigate(id)
  }

  // The rooms of Tools, from the list the Tools page draws. ShapeRho goes by its own name.
  const ids: readonly RoomID[] = [...SCREENS.map((screen) => screen.id), COMPUTER]

  const rooms = () =>
    ids.map(
      (room): OpenRhoPlace => ({
        id: `room:${room}`,
        name:
          room === "make3d"
            ? families.find((family) => family.id === "shaperho")!.name
            : language.t(`openrho.tools.${room}`),
        sign: MARKS[room],
        waits: false,
        count: () => undefined,
        current: () => false,
        open: () => goTo("tools", room),
      }),
    )

  return createMemo((): OpenRhoPlace[] => [
    ...placesOn(side.side()).map(
      (place): OpenRhoPlace => ({
        id: place.id,
        name: language.t(place.words),
        sign: place.sign,
        waits: !!place.waits,
        count: () => counts[place.id]?.(),
        current: () => current(place.id),
        open: () => open(place.id),
      }),
    ),
    ...rooms(),
  ])
}
