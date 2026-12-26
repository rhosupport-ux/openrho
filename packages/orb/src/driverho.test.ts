import { expect, test } from "bun:test"
import { createDriveRho } from "./driverho"

const stand = [process.execPath, `${import.meta.dir}/fixture/driverho.ts`]

test("a look is DriveRho's screenshot, handed on as a picture", async () => {
  const drive = createDriveRho(stand)
  expect(await drive.see()).toBe("data:image/jpeg;base64,AAAA")
  expect(await drive.see()).toBe("data:image/jpeg;base64,AAAA")
  await drive.close()
})

test("what DriveRho refuses is said in its words, and a missing DriveRho is named", async () => {
  const drive = createDriveRho(stand, { ...process.env, FIXTURE_REFUSES: "1" } as Record<string, string>)
  expect(await drive.see().catch((error: Error) => error.message)).toBe("The owner pressed Esc.")
  await drive.close()
  const missing = createDriveRho(["no-such-program-here"]).see()
  expect(await missing.catch((error: Error) => error.message)).toContain("DriveRho is not on this computer")
})
