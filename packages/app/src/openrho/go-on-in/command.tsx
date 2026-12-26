import { createResource } from "solid-js"
import { useCommand } from "@/shell/commands/command"
import type { SessionModel } from "@/session/model"
import { useServer } from "@/runtime/server/current"
import { arrived } from "@/openrho/arrived"
import { useT } from "@/openrho/use-t"
import { goOnApi } from "./api"
import { useGoOnStart } from "./start"

/** The keyboard's way to go on in another program: one command for each program found on this computer. */
export function useGoOnCommand(session: SessionModel) {
  const t = useT()
  const server = useServer()
  const start = useGoOnStart()

  const [found] = createResource(
    () => server.key,
    () => server.ctx.sdk.api.experimental.harness.programs(),
  )

  const command = useCommand()

  command.register("openrho-go-on", () =>
    (arrived(found)?.programs ?? []).map((program) => ({
      id: "session.openrho.goOn." + program.id,
      title: t("openrho.goOn.command", { name: program.name }),
      description: t("openrho.goOn.command.description"),
      category: t("openrho.goOn.title"),
      section: "session",
      keywords: "go on another program, Claude, Codex, Pi, Kimi Code, Grok Build, terminal",
      disabled: !session.data.info(),
      onSelect: () => {
        const info = session.data.info()

        if (!info) return

        start({
          program,
          sessionID: info.id,
          cwd: info.location.directory,
          api: goOnApi(server.ctx, info.id),
        })
      },
    })),
  )
}
