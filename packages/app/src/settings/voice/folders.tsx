import { For, Show } from "solid-js"
import { comparablePathKey, getFilename } from "@openrho/util/path"
import { Glyph, Line, List, Section } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { useServer } from "@/runtime/server/current"
import { useSettings } from "@/settings/model"
import { useDirectoryPicker } from "@/workspaces/selection/picker"

/** The folders the talk's AI may look into: kept on this computer, empty until someone adds one. */
export function FoldersPanel() {
  const t = useT()
  const settings = useSettings()
  const server = useServer()
  const pick = useDirectoryPicker()

  const add = (path: string) =>
    settings.call.setFolders([
      ...settings.call.folders().filter((folder) => comparablePathKey(folder) !== comparablePathKey(path)),
      path,
    ])

  const choose = () =>
    pick({
      server: server.conn,
      title: t("openrho.voice.folders.add"),
      onSelect: (result) => {
        const path = Array.isArray(result) ? result[0] : result

        if (path) add(path)
      },
    })

  return (
    <Section label={t("openrho.voice.folders")}>
      <p class="rb-note">{t("openrho.voice.folders.note")}</p>
      <List>
        <For each={settings.call.folders()}>
          {(folder) => (
            <Line
              icon={<Glyph name="folder" />}
              title={getFilename(folder) || folder}
              detail={folder}
              end={
                <button
                  type="button"
                  class="or-act"
                  aria-label={t("openrho.voice.folders.remove")}
                  onClick={() => settings.call.setFolders(settings.call.folders().filter((one) => one !== folder))}
                >
                  <Glyph name="x" small />
                </button>
              }
            />
          )}
        </For>
        <Line icon={<Glyph name="plus" />} title={t("openrho.voice.folders.add")} onOpen={choose} />
      </List>
      <Show when={!settings.call.folders().length}>
        <p class="rb-note">{t("openrho.voice.folders.none")}</p>
      </Show>
    </Section>
  )
}
