import { expect, test } from "../../lab/playwright/test"

/** What one test below leaves on the page's window. */
declare global {
  interface Window {
    give?: () => void
    track?: MediaStreamTrack
  }
}

const place = (page: import("@playwright/test").Page) => page.locator('[data-component="openrho-your-voice"]')

test.describe("Your voice", () => {
  test("says who the voices are and which one reads now", async ({ mount, page }) => {
    await mount("app-settings-your-voice--saved")
    await expect(place(page).getByText("Me, reading")).toBeVisible()
    await expect(place(page).getByRole("button", { name: "Me, reading" })).toHaveAttribute("aria-pressed", "true")
    await expect(place(page).getByRole("button", { name: "Delete" })).toHaveCount(3)
  })

  test("a sign-in made from the panel brings the voices, with no desktop voice state to say so", async ({
    mount,
    page,
  }) => {
    await mount("app-settings-your-voice--signs-in")
    await place(page).getByRole("button", { name: "Sign in" }).click()
    await expect(place(page).getByText("Me, reading")).toBeVisible()
  })

  test("without the tick no voice is sent, however Save was reached", async ({ mount, page }) => {
    await mount("app-settings-your-voice--ready-to-save")
    const save = page.getByRole("dialog").getByRole("button", { name: "Save this voice" })
    await expect(save).toBeDisabled()
    await save.evaluate((button: HTMLButtonElement) => {
      button.disabled = false
      button.click()
    })
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.dataset.voiceSent)).toBeUndefined()
  })

  test("while a brought file is read, nothing else can be recorded or brought", async ({ mount, page }) => {
    await mount("app-settings-your-voice--reading-file")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("button", { name: "Record your voice" })).toBeDisabled()
    await expect(dialog.getByRole("button", { name: "Bring a recording" })).toBeDisabled()
  })

  test("signed out, it asks for the sign-in instead of offering to make one", async ({ mount, page }) => {
    await mount("app-settings-your-voice--signed-out")
    await expect(place(page).getByText("Sign in to RHOBEAR to make one")).toBeVisible()
    await expect(place(page).getByRole("button", { name: "Record your voice" })).toHaveCount(0)
  })

  test("every place used, it says what to do instead of the buttons", async ({ mount, page }) => {
    await mount("app-settings-your-voice--full")
    await expect(place(page).getByText("All your voice places are used. Delete one to make another.")).toBeVisible()
    await expect(place(page).getByRole("button", { name: "Record your voice" })).toHaveCount(0)
  })

  test("the last step reads out the consent line with the name in it, and Save waits for the tick", async ({
    mount,
    page,
  }) => {
    await mount("app-settings-your-voice--ready-to-save")
    const dialog = page.getByRole("dialog")

    await expect(dialog).toContainText("This is my own voice. I agree that a voice model may be made")
    await expect(dialog.getByRole("checkbox")).not.toBeChecked()
    await expect(dialog.getByRole("button", { name: "Save this voice" })).toBeDisabled()
  })

  test("a recording that heard nothing says so, and keeps no recording", async ({ mount, page }) => {
    await mount("app-settings-your-voice--nothing-heard")
    await expect(page.getByRole("alert")).toContainText("Nothing was heard in the recording.")
    await expect(page.getByRole("button", { name: "Listen" })).toHaveCount(0)
  })

  test("the words to read out are the line the service listens for, not the consent that is ticked", async ({
    mount,
    page,
  }) => {
    await mount("app-settings-your-voice--read-this-out")
    await expect(page.locator('[data-part="consent"]')).toHaveText(
      "I agree that RHOBEAR may make a copy of my voice. My name is Sam Rivera.",
    )
  })

  test("Record gives way to Stop at once, not after the first second", async ({ mount, page }) => {
    await mount("app-settings-your-voice--just-started")
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Record your voice" })).toHaveCount(0)
  })

  test("while the microphone records, Back is not offered", async ({ mount, page }) => {
    await mount("app-settings-your-voice--recording")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("button", { name: "Stop" })).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Back" })).toBeDisabled()
  })

  test("closed while the microphone was still opening, the microphone is let go", async ({ mount, page }) => {
    await mount("app-settings-your-voice--no-voices")
    await page.evaluate(() => {
      const stream = new AudioContext().createMediaStreamDestination().stream
      window.track = stream.getTracks()[0]
      navigator.mediaDevices.getUserMedia = () => new Promise((resolve) => (window.give = () => resolve(stream)))
    })
    await place(page).getByRole("button", { name: "Record your voice" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("textbox").fill("Sam Rivera")
    await dialog.getByRole("button", { name: "Next" }).click()
    await dialog.getByRole("button", { name: "Record your voice" }).click()
    await page.waitForFunction(() => "give" in window)
    // The dimmed page around the sheet, which closes it.
    await page.mouse.click(5, 5)
    await expect(dialog).toHaveCount(0)
    await page.evaluate(() => window.give?.())
    await expect
      .poll(() => page.evaluate(() => window.track?.readyState))
      .toBe("ended")
  })

  test("a voice that cannot be heard now says why", async ({ mount, page }) => {
    await mount("app-settings-your-voice--saved")
    await place(page).getByRole("button", { name: "Hear" }).first().click()
    await expect(place(page).getByRole("alert")).toContainText("samples")
  })

  test("a voice that fails to be made after the sheet was closed says so", async ({ mount, page }) => {
    await mount("app-settings-your-voice--saved")
    await place(page).getByRole("button", { name: "Record your voice" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("textbox").fill("Sam Rivera")
    await dialog.getByRole("button", { name: "Next" }).click()
    await page.locator("#openrho-voice-file").setInputFiles({ name: "voice.wav", mimeType: "audio/wav", buffer: tone() })
    await dialog.getByRole("button", { name: "Listen" }).waitFor()
    await dialog.getByRole("button", { name: "Next" }).click()
    await dialog.getByRole("checkbox").check()
    await dialog.getByRole("textbox").fill("Me, reading")
    await dialog.getByRole("button", { name: "Save this voice" }).click()
    await expect(dialog).toContainText("You can close this and carry on.")
    await page.mouse.click(5, 5)
    await expect(dialog).toHaveCount(0)
    await expect(place(page).getByRole("alert")).toContainText("busy")
  })

  test("a list that could not be read offers to try again", async ({ mount, page }) => {
    await mount("app-settings-your-voice--list-down")
    await place(page).getByRole("button", { name: "Try again" }).click()
    await expect(place(page).getByText("Me, reading")).toBeVisible()
    await expect(place(page).getByRole("alert")).toHaveCount(0)
  })

  test("deleting the voice that reads now chooses the plain RHOBEAR voice", async ({ mount, page }) => {
    await mount("app-settings-your-voice--saved")
    await place(page).getByRole("button", { name: "Delete" }).first().click()
    await place(page).getByRole("button", { name: "Delete it" }).click()
    await expect(page.locator('[data-slot="chose"]')).toHaveText('{"output":"rhobear","voice":"alba"}')
  })

  test("a recording can be brought from the keyboard", async ({ mount, page }) => {
    await mount("app-settings-your-voice--read-this-out")
    const chooser = page.waitForEvent("filechooser")
    await page.getByRole("dialog").getByRole("button", { name: "Bring a recording" }).press("Enter")
    await chooser
  })
})

/** Two seconds of a tone at 24 kHz mono 16-bit, as a WAV the page can decode. */
function tone() {
  const rate = 24_000
  const samples = rate * 2
  const buffer = Buffer.alloc(44 + samples * 2)

  buffer.write("RIFF", 0)
  buffer.writeUInt32LE(36 + samples * 2, 4)
  buffer.write("WAVE", 8)
  buffer.write("fmt ", 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write("data", 36)
  buffer.writeUInt32LE(samples * 2, 40)

  for (let at = 0; at < samples; at++) buffer.writeInt16LE(Math.round(Math.sin(at / 10) * 12_000), 44 + at * 2)

  return buffer
}
