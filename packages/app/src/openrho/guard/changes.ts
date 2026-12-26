import { Option, Schema } from "effect"

const decode = Schema.decodeUnknownOption(
  Schema.Struct({ files: Schema.Array(Schema.Struct({ file: Schema.String, patch: Schema.String })) }),
)

export type ChangeLine = { readonly kind: "added" | "removed" | "file"; readonly text: string }

/** What an edit that waits for a yes will add and take away, as the engine worked it out before it asked. */
export function changeLines(metadata: unknown): readonly ChangeLine[] {
  const files = Option.getOrUndefined(decode(metadata))?.files ?? []

  return files.flatMap((item) => {
    const lines = item.patch.split("\n")
    const start = lines.findIndex((line) => line.startsWith("@@"))

    const changed = (start < 0 ? [] : lines.slice(start)).flatMap((line): ChangeLine[] => {
      if (line.startsWith("+")) return [{ kind: "added", text: line.slice(1) }]

      return line.startsWith("-") ? [{ kind: "removed", text: line.slice(1) }] : []
    })

    return files.length > 1 ? [{ kind: "file" as const, text: item.file }, ...changed] : changed
  })
}
