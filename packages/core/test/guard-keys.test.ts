import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { GuardKeys } from "../src/guard/keys"

const root = mkdtempSync(path.join(os.tmpdir(), "guard-keys-"))
mkdirSync(path.join(root, "packages", "web"), { recursive: true })
writeFileSync(
  path.join(root, ".env"),
  'PAY_KEY=stand-in-pay-1234\nexport API_TOKEN="stand-in-token-99" # mine\nDB_PASSWORD=postgres\nPORT=3000\nKEY_FILE=/etc/keys/shop.pem\n',
)
writeFileSync(
  path.join(root, "packages", "web", ".env.local"),
  "DATABASE_URL=postgres://sam:s3cret-w0rd@db.example/shop\n",
)
writeFileSync(path.join(root, ".env.example"), "PAY_KEY=put-your-key-here-1\n")
afterAll(() => rmSync(root, { recursive: true }))

describe("keys of a project", () => {
  test("only what is long and odd enough counts, by its name", () => {
    expect(
      GuardKeys.known([root], { HOME: "/home/sam", SHOP_TOKEN: "started-with-1", SSH_AUTH_SOCK: "/run/x.sock" }),
    ).toEqual({
      SHOP_TOKEN: "started-with-1",
      PAY_KEY: "stand-in-pay-1234",
      API_TOKEN: "stand-in-token-99",
      DATABASE_URL: "postgres://sam:s3cret-w0rd@db.example/shop",
    })
  })

  test("their values are left out of a text, everything else stays", () => {
    const redactor = GuardKeys.redactor([root], {})
    expect(redactor.text("a stand-in-pay-1234 b postgres 3000")).toBe("a [REDACTED:PAY_KEY] b postgres 3000")
  })

  test("a name, an address or a key meant for the page is none", () => {
    expect(
      GuardKeys.written(
        [
          "AUTHOR=sam.cook-1",
          "AUTH_APP_NAME=mug-shop-app",
          "AUTH0_DOMAIN=mugs.eu.auth0.com",
          "TOKEN_AUDIENCE=api.shop.example",
          "SESSION_KEY_PREFIX=shop:session",
          "STRIPE_PUBLISHABLE_KEY=pk_test_51Habcdef",
          "STRIPE_KEY=pk_test_51Habcdef",
          "NEXT_PUBLIC_MAP_KEY=AIzaSyB1234567890abc",
          "PRIVATE_MAIL=sam@shop.example",
          "KEY_FOLDER=./keys/2024-shop",
        ].join("\n"),
      ),
    ).toEqual({})
    expect(
      Object.keys(
        GuardKeys.written(
          [
            "STRIPE_SECRET_KEY=sk_test_51Habcdef",
            "AUTH_A=ghp_abcdefghijklmnop",
            "AUTH_B=9f86d081884c7d659a2feaa0",
            "DB_PASSWORD=correct-horse-battery",
            "JWT_SECRET=standinsupersecretvalue",
            "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE",
          ].join("\n"),
        ),
      ),
    ).toHaveLength(6)
  })

  test("a stand-in never goes into a file that has none", () => {
    const text = 'loadStripe("[REDACTED:PAY_KEY]")'
    expect(GuardKeys.standIn({ path: "a.js", content: text }, () => "loadStripe(1)")).toBe("[REDACTED:PAY_KEY]")
    expect(GuardKeys.standIn({ command: `echo '${text}' > a.js` }, () => undefined)).toBe("[REDACTED:PAY_KEY]")
    expect(GuardKeys.standIn({ path: "a.js", content: text }, () => text)).toBeUndefined()
    expect(GuardKeys.standIn({ path: "a.js", content: "x" }, () => undefined)).toBeUndefined()
  })
})
