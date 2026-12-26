import { createSignal, type JSX } from "solid-js"
import { useTheme } from "@openrho/ui/theme/context"
import { MemoryLowCard } from "./memory-notice"

export default {
  title: "App/OpenRho/Memory",
  id: "app-openrho-memory",
}

const GIB = 1024 ** 3

/** The card sits over the box in the app; here it stands on the page, in the window's own colours. */
function Frame(props: { children: JSX.Element }) {
  const theme = useTheme()

  return (
    <div
      class="rb-app"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
      style={{ padding: "24px", "max-width": "760px", display: "flex", "flex-direction": "column", gap: "12px" }}
    >
      {props.children}
    </div>
  )
}

/** What each way out would do, so a reviewer sees the card answer without leaving the page. */
function Card(props: {
  working: number
  available: number
  total: number
  server?: string
  chats?: readonly { title: string; bytes: number }[]
}) {
  const [did, setDid] = createSignal("nothing yet")

  return (
    <Frame>
      <MemoryLowCard
        working={props.working}
        available={props.available}
        total={props.total}
        chats={props.chats}
        server={props.server}
        getServer={() => setDid("Get a server")}
        use={() => setDid(`Use ${props.server}`)}
        close={() => setDid("Dismiss")}
      />
      <small>{did()}</small>
    </Frame>
  )
}

/** Three chats working, and 1.2 GB of 16 GB left. */
export const Low = {
  render: () => <Card working={3} available={1.2 * GIB} total={16 * GIB} />,
}

/** One chat working: the same card says one agent. */
export const One = {
  render: () => <Card working={1} available={0.9 * GIB} total={16 * GIB} />,
}

/** A server is rented already, so the card offers to go on with it instead of selling another. */
export const WithServer = {
  render: () => <Card working={2} available={0.6 * GIB} total={16 * GIB} server="Cpx21" />,
}

/** A small computer: 400 MB of 4 GB left, under the quarter-of-the-memory line. */
export const Small = {
  render: () => <Card working={2} available={0.4 * GIB} total={4 * GIB} />,
}

/** The engine can tell whose programs are whose, and names the two chats that hold the most. */
export const WithChats = {
  render: () => (
    <Card
      working={3}
      available={1.2 * GIB}
      total={16 * GIB}
      chats={[
        { title: "Fix the sign-in on small phones", bytes: 3.4 * GIB },
        { title: "Nightly build", bytes: 1.1 * GIB },
      ]}
    />
  ),
}
