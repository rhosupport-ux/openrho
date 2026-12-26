import { comparablePath } from "@openrho/util/path"
import { ServerConnection } from "@/runtime/server/registry"
import type { ServerCtx } from "@/runtime/server/runtime"
import { useMachineName } from "./frame"
import { thisComputer } from "./model"
import { placeLabel } from "./place"
import { useT } from "./use-t"

/** A computer as the window holds it. */
type Computer = { readonly conn: ServerConnection.Any; readonly ctx: ServerCtx }

/** The words for a place, on whichever computer it is. */
export function usePlaceWords() {
  const t = useT()
  const machine = useMachineName()
  const homeOf = (server: Computer) => server.ctx.sync.data.path.home

  return {
    /** Whether that folder is the person's home folder there. */
    home: (server: Computer, directory: string) => {
      const home = homeOf(server)

      return !!home && comparablePath(directory) === comparablePath(home)
    },
    label: (input: {
      server: Computer
      directory: string
      known: readonly string[]
      /** There is more than one computer, so which one is meant is said too. */
      several: boolean
    }) => {
      const conn = input.server.conn
      const here = thisComputer(conn, ServerConnection.http(conn)?.url)

      return placeLabel(
        {
          directory: input.directory,
          home: homeOf(input.server),
          known: input.known,
          machine: input.several ? (here ? t("openrho.machine.here") : machine(conn)) : undefined,
        },
        {
          home: t("openrho.where.home"),
          on: (folder, name) => t("openrho.where.on", { folder, machine: name }),
        },
      )
    },
  }
}
