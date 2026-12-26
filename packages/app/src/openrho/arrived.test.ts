import { expect, test } from "bun:test"
import { createEffect, createResource, createRoot } from "solid-js"
import { arrived } from "./arrived"

test("a read that failed holds nothing, where looking at it directly takes the page down", async () => {
  await createRoot(async (dispose) => {
    const [order] = createResource(async (): Promise<{ status: string }> => {
      throw new Error("the cloud did not answer")
    })

    const seen: (string | undefined)[] = []

    createEffect(() => seen.push(arrived(order)?.status))
    await Bun.sleep(5)

    expect(order.state).toBe("errored")
    expect(() => order.latest?.status).toThrow("the cloud did not answer")
    expect(seen.every((status) => status === undefined)).toBe(true)
    dispose()
  })
})

test("a page looks at the server order only through the guarded read", async () => {
  const page = await Bun.file(new URL("./market/servers.tsx", import.meta.url)).text()

  expect(page).not.toMatch(/\border\.latest\b|\border\(\)/)
})
