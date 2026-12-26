import { Room } from "@openrho/schema/room"
import { NonNegativeInt } from "@openrho/schema/schema"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError, RoomNotFoundError } from "../errors.js"

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({ identifier: `room.${name}`, summary, description })

const params = { roomID: Room.ID }
const done = HttpApiSchema.NoContent

/** Rooms: the person and several of their agents in one chat. */
export const RoomGroup = HttpApiGroup.make("server.room")
  .add(
    HttpApiEndpoint.get("room.list", "/api/room", {
      success: Schema.Struct({ data: Schema.Array(Room.Info) }),
    }).annotateMerge(about("list", "List rooms", "Every room, the one used last first.")),
  )
  .add(
    HttpApiEndpoint.post("room.create", "/api/room", {
      payload: Room.CreateInput,
      success: Room.Info,
      error: InvalidRequestError,
    }).annotateMerge(about("create", "Open a room", "Each member gets a chat of its own in the room's folder.")),
  )
  .add(
    HttpApiEndpoint.get("room.get", "/api/room/:roomID", {
      params,
      success: Room.Info,
      error: RoomNotFoundError,
    }).annotateMerge(about("get", "Read a room", "Who is in it, who is working, and what it has used.")),
  )
  .add(
    HttpApiEndpoint.patch("room.rename", "/api/room/:roomID", {
      params,
      payload: Schema.Struct({ name: Schema.String }),
      success: done,
      error: [RoomNotFoundError, InvalidRequestError],
    }).annotateMerge(about("rename", "Rename a room", "Only the name changes.")),
  )
  .add(
    HttpApiEndpoint.delete("room.remove", "/api/room/:roomID", {
      params,
      success: done,
      error: RoomNotFoundError,
    }).annotateMerge(about("remove", "Delete a room", "What was said in the room goes. The members' chats stay.")),
  )
  .add(
    HttpApiEndpoint.get("room.messages", "/api/room/:roomID/message", {
      params,
      query: { after: Schema.NumberFromString.pipe(Schema.decodeTo(NonNegativeInt), Schema.optional) },
      success: Schema.Struct({ data: Schema.Array(Room.Message) }),
      error: RoomNotFoundError,
    }).annotateMerge(about("messages", "Read what was said", "Oldest first. With `after`, only what came since.")),
  )
  .add(
    HttpApiEndpoint.post("room.send", "/api/room/:roomID/message", {
      params,
      payload: Schema.Struct({ text: Schema.String }),
      success: done,
      error: [RoomNotFoundError, InvalidRequestError],
    }).annotateMerge(about("send", "Say something", "The person's words. They call whom they name with @.")),
  )
  .add(
    HttpApiEndpoint.post("room.addMember", "/api/room/:roomID/member", {
      params,
      payload: Room.NewMember,
      success: done,
      error: [RoomNotFoundError, InvalidRequestError],
    }).annotateMerge(about("addMember", "Add an agent", "It gets a chat of its own.")),
  )
  .add(
    HttpApiEndpoint.delete("room.removeMember", "/api/room/:roomID/member/:memberID", {
      params: { ...params, memberID: Room.MemberID },
      success: done,
      error: RoomNotFoundError,
    }).annotateMerge(about("removeMember", "Take an agent out", "It is stopped. Its chat stays.")),
  )
  .add(
    HttpApiEndpoint.post("room.stop", "/api/room/:roomID/stop", {
      params,
      success: done,
      error: RoomNotFoundError,
    }).annotateMerge(about("stop", "Stop the whole room", "Everybody stops. What was said stays.")),
  )
  .add(
    HttpApiEndpoint.post("room.goOn", "/api/room/:roomID/go-on", {
      params,
      success: done,
      error: RoomNotFoundError,
    }).annotateMerge(about("goOn", "Go on", "The person's yes after the room asked, or after a stop.")),
  )
  .annotateMerge(OpenApi.annotations({ title: "room", description: "Several agents and the person in one chat." }))
