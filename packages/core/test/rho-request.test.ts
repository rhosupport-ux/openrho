import { expect, test } from "bun:test"
import { authorizeInferenceRequest } from "../src/rho/request"

test("injects the vault key only for its configured inference endpoint", () => {
  const request = new Request("https://proxy.example.test/v1/chat/completions", { method: "POST", headers: { authorization: "Bearer rho-system-vault" }, body: "{}" })
  const authorized = authorizeInferenceRequest(request, { baseUrl: "https://proxy.example.test/v1", token: "synthetic-key" })
  expect(authorized.headers.get("authorization")).toBe("Bearer synthetic-key")
  expect(authorized.redirect).toBe("error")
})

test("refuses a different origin, path, or credential marker", () => {
  const key = { baseUrl: "https://proxy.example.test/v1", token: "synthetic-key" }
  for (const url of ["https://elsewhere.test/v1/chat", "https://proxy.example.test/v10/chat"]) {
    expect(() => authorizeInferenceRequest(new Request(url, { headers: { authorization: "Bearer rho-system-vault" } }), key)).toThrow()
  }
  expect(() => authorizeInferenceRequest(new Request("https://proxy.example.test/v1/chat", { headers: { authorization: "Bearer other" } }), key)).toThrow()
})
