import { describe, expect, test } from "bun:test"
import { rhoAccountLabel } from "../../src/feature-plugins/home/footer"

describe("rho status account label", () => {
  const account = (status?: string) => ({ id: "rhobear", connections: [{ type: "credential", status }] })

  test("asks to sign in until this computer is signed in", () => {
    expect(rhoAccountLabel(undefined, [])).toBeUndefined()
    expect(rhoAccountLabel({ id: "rhobear", connections: [] }, [])).toBe("RHOBEAR · Sign in")
    expect(rhoAccountLabel(account("expired"), [])).toBe("RHOBEAR · Sign in")
  })

  test("shows the balance once signed in, and says signed in while the balance is not read yet", () => {
    const provider = { integrationID: "rhobear", name: "RHOBEAR · $18.42 left" }
    expect(rhoAccountLabel(account(), [provider])).toBe("$18.42 credit")
    expect(rhoAccountLabel(account(), [{ ...provider, name: "RHOBEAR" }])).toBe("RHOBEAR · Signed in")
  })
})
