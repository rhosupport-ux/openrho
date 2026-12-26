import { describe, expect, test } from "bun:test"
import { deleteVoiceClone, makeVoiceClone, voiceCloneSample, voiceClones } from "@openrho/core/rho/voice-clones"

const CLOUD = "https://api.rhobear.ai"

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

/** A WAV: the header a reader needs, then one silent sample. */
const wav = new Uint8Array(46)

const LIST = {
  clones: [
    {
      id: "c1",
      name: "Me, reading",
      ownerName: "Sam Rivera",
      consentBasis: "own",
      createdAt: "2026-12-20T10:00:00.000Z",
    },
    // A row the app cannot show is left out rather than shown half read.
    { id: "c2", name: "" },
  ],
  max: 10,
  canMake: true,
  canHear: true,
  consent: { own: "I am {owner_name} and this is my voice.", permission: "I am {owner_name} and they agreed." },
  consentLine: "I am {owner_name} and this is my voice.",
  consentVersion: "3",
}

describe("the voices of one's own", () => {
  test("are read as the service sends them, with the account session and nothing else", async () => {
    const seen: string[] = []
    const list = await voiceClones(CLOUD, "s", async (input, init) => {
      seen.push(`${init?.method} ${input} ${new Headers(init?.headers).get("authorization")}`)

      return answer(LIST)
    })

    expect(seen).toEqual([`GET ${CLOUD}/v1/voice/clones Bearer s`])
    expect(list).toEqual({
      clones: [
        {
          id: "c1",
          name: "Me, reading",
          ownerName: "Sam Rivera",
          consentBasis: "own",
          createdAt: "2026-12-20T10:00:00.000Z",
        },
      ],
      max: 10,
      canMake: true,
      canHear: true,
      consent: { own: "I am {owner_name} and this is my voice.", permission: "I am {owner_name} and they agreed." },
      consentLine: "I am {owner_name} and this is my voice.",
    })
  })

  test("a list without a cap is refused, not shown as no voices", async () => {
    await expect(voiceClones(CLOUD, "s", async () => answer({ ...LIST, max: 0 }))).rejects.toThrow()
    await expect(voiceClones(CLOUD, "s", async () => answer({ ...LIST, clones: undefined }))).rejects.toThrow()
  })

  test("making one sends exactly the page's body, and answers with the voice it made", async () => {
    const sent: { url: string; method?: string; type: string | null; body: string }[] = []
    const body = {
      name: "Me, reading",
      owner_name: "Sam Rivera",
      ref_audio: "AQID",
      ref_text: "I am Sam Rivera and this is my voice. The north wind and the sun.",
      consent: { basis: "own" as const, accepted: true as const },
    }
    const made = await makeVoiceClone(CLOUD, "s", body, async (input, init) => {
      sent.push({
        url: String(input),
        method: init?.method,
        type: new Headers(init?.headers).get("content-type"),
        body: String(init?.body),
      })

      return answer({ id: "c3", name: "Me, reading", consentVersion: "3" }, 201)
    })

    expect(made).toEqual({ id: "c3", name: "Me, reading" })
    expect(sent).toEqual([
      {
        url: `${CLOUD}/v1/voice/clones`,
        method: "POST",
        type: "application/json",
        body: JSON.stringify(body),
      },
    ])
  })

  test("the name the service refuses with is the one the app gets, to say in its own words", async () => {
    const refuses =
      (code: string, status = 400) =>
      async () =>
        answer({ error: code }, status)
    const body = {
      name: "Me",
      owner_name: "Sam",
      ref_audio: "AQID",
      ref_text: "I am Sam.",
      consent: { basis: "own" as const, accepted: true as const },
    }

    await expect(makeVoiceClone(CLOUD, "s", body, refuses("too_many_clones"))).rejects.toThrow("too_many_clones")
    await expect(makeVoiceClone(CLOUD, "s", body, refuses("consent_not_spoken"))).rejects.toThrow("consent_not_spoken")
    await expect(voiceClones(CLOUD, "s", refuses("unauthorized", 401))).rejects.toThrow("unauthorized")
    // A failure with no name stays a failure: it is never read as a voice.
    await expect(voiceClones(CLOUD, "s", async () => new Response("", { status: 500 }))).rejects.toThrow("HTTP 500")
  })

  test("a sample comes back as the recording, and one that is gone says so", async () => {
    const sample = await voiceCloneSample(CLOUD, "s", "c1", async (input, init) => {
      expect(String(input)).toBe(`${CLOUD}/v1/voice/clones/c1/sample`)
      expect(init?.method).toBe("POST")

      return new Response(wav)
    })

    expect(sample).toEqual(wav)
    await expect(
      voiceCloneSample(CLOUD, "s", "c1", async () => answer({ error: "too_many_samples" }, 429)),
    ).rejects.toThrow("too_many_samples")
    await expect(voiceCloneSample(CLOUD, "s", "c1", async () => new Response(new Uint8Array(10)))).rejects.toThrow()
  })

  test("deleting one answers whether it was still there", async () => {
    const del = (status: number) => async () => (status === 200 ? answer({ deleted: true }) : answer({}, status))

    expect(await deleteVoiceClone(CLOUD, "s", "c1", del(200))).toEqual({ deleted: true })
    expect(await deleteVoiceClone(CLOUD, "s", "c1", del(404))).toEqual({ deleted: false })
    await expect(deleteVoiceClone(CLOUD, "s", "c1", del(503))).rejects.toThrow()
  })
})
