import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { readComputers } from "./list"

type Reply = { status?: number; body: string; type?: string }

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "accept",
  "access-control-allow-methods": "GET",
}

type Fixture = { server?: Server; reply: (request: { path: string }) => Reply; base: string }

const fixture: Fixture = {
  reply: () => ({ body: "null" }),
  base: "",
}

beforeAll(async () => {
  fixture.server = createServer((request, response) => {
    if (request.method === "OPTIONS") {
      response.writeHead(204, cors)
      response.end()

      return
    }

    const answer = fixture.reply({ path: request.url ?? "" })
    response.writeHead(answer.status ?? 200, { ...cors, "content-type": answer.type ?? "application/json" })
    response.end(answer.body)
  })
  await new Promise<void>((done) => fixture.server?.listen(0, "127.0.0.1", done))
  // SAFETY: the server listens on a TCP port, so its address is an AddressInfo with a port.
  fixture.base = `http://127.0.0.1:${(fixture.server?.address() as AddressInfo).port}`
})

afterAll(() => void fixture.server?.close())

describe("the computers list the window reads from the local engine", () => {
  test("reads the account's computers from one path on the local engine", async () => {
    let path = ""
    fixture.reply = (request) => {
      path = request.path

      return { body: JSON.stringify({ computers: [{ id: "a", name: "Studio", online: true, away: "closed" }] }) }
    }

    await expect(readComputers(fixture.base)).resolves.toEqual({
      computers: [{ id: "a", name: "Studio", online: true, away: "closed" }],
    })
    expect(path).toBe("/api/experimental/rhobear/computers")
  })

  test("null means signed out", async () => {
    fixture.reply = () => ({ body: "null" })

    await expect(readComputers(fixture.base)).resolves.toBeNull()
  })

  test("a 401 is an error, never an empty list", async () => {
    fixture.reply = () => ({ status: 401, body: JSON.stringify({ error: "signed_out" }) })

    await expect(readComputers(fixture.base)).rejects.toThrow()
  })

  test("a failed read is an error, never an empty list", async () => {
    fixture.reply = () => ({ status: 500, body: JSON.stringify({ error: "boom" }) })

    await expect(readComputers(fixture.base)).rejects.toThrow()
  })

  test("an answer that is not the list is an error, never an empty list", async () => {
    fixture.reply = () => ({ body: JSON.stringify({ computers: [{ id: "a" }] }) })

    await expect(readComputers(fixture.base)).rejects.toThrow()
  })

  test("a signal stops the read", async () => {
    const abort = new AbortController()
    abort.abort()

    await expect(readComputers(fixture.base, abort.signal)).rejects.toThrow()
  })
})
