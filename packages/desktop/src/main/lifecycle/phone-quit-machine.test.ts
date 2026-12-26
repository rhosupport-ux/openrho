import { expect, test } from "bun:test"
import { initialState, transition, type Event, type State } from "./phone-quit-machine"

const replay = (events: readonly Event[]) =>
  events.reduce<{ state: State; held: boolean[]; commands: string[] }>(
    (result, event) => {
      const next = transition(result.state, event)

      return {
        state: next.state,
        held: [...result.held, next.holdsQuit],
        commands: [...result.commands, ...next.commands.map((command) => command.type)],
      }
    },
    { state: initialState, held: [], commands: [] },
  )

const quit: Event = { type: "quit.requested", ready: true }

test("a quit asks once, and the quit that follows Quit goes through", () => {
  const result = replay([quit, quit, { type: "answered", choice: "quit" }, quit])
  expect(result.commands).toEqual(["ask", "quit"])
  expect(result.held).toEqual([true, true, false, false])
})

test("keeping it ready closes the windows, and the next quit asks again", () => {
  expect(replay([quit, { type: "answered", choice: "keep" }, quit]).commands).toEqual(["ask", "close-windows", "ask"])
})

test("opening the app again takes the question away; its late answer does nothing", () => {
  const result = replay([quit, { type: "app.started-again" }, { type: "answered", choice: "quit" }])
  expect(result.commands).toEqual(["ask", "dismiss"])
})

test("someone who does not keep it ready is not asked", () => {
  expect(replay([{ type: "quit.requested", ready: false }])).toMatchObject({ held: [false], commands: [] })
})
