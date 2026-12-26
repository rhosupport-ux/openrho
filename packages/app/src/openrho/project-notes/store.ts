import { Schema } from "effect"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import type { ServerScope } from "@/runtime/server/scope"

/** Which chats said Not Now, and how many times each project did: twice is quiet for good. */
const ProjectNotes = Persistence.struct({
  chats: Persistence.array(Schema.String),
  projects: Persistence.record(Schema.Finite),
})

/** The app's own store, kept per server so two computers' projects never share a count. */
export function projectNotes(scope: ServerScope) {
  return persisted({ ...Persist.serverGlobal(scope, "project.notes"), sync: true }, ProjectNotes, {
    chats: [],
    projects: {},
  })
}
