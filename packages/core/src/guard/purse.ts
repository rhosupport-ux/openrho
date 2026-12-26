export * as GuardPurse from "./purse.js"

import { Duration, Effect } from "effect"
import { accountCredit, planCredits } from "../rho/account.js"
import { systemVault } from "../rho/credential-vault.js"
import { readCloudCredential, rhoHome } from "../rho/session.js"
import { ACCOUNT, local, type Purse } from "./big.js"

/** What the account said is worth reading again after: it moves while a chat runs, but not much in a minute. */
const KEEP_MS = 60_000
/** A guard question must not wait on the cloud: the person is looking at the card. */
const WAIT = Duration.millis(1_500)
/** 1,000 plan credits are one dollar. */
const CREDITS = 1_000

/** The plan's credits left, where there is a plan, and the account's RHOBEAR credit in dollars, of one sign-in. */
type Account = { readonly who: string; readonly plan?: number; readonly credit: number }

/** What was read last, and for which sign-in: another account's balance is not this one's. */
let kept: { at: number; who: string; account: Account } | undefined

/** A big job that starts spends something: what was read before it is no longer what is left. */
export const forget = () => {
  kept = undefined
}

/**
 * The account only counts a job as it is made, so jobs started close together each see the same balance. A job that
 * started, or waits on a card, keeps a share of the plan until the account has had time to count it: the credits it
 * takes (all of them where nobody knows the price), and what the account said was left when it came.
 */
type Share = { readonly need: number; readonly plan: number; readonly at: number; readonly yes?: true }
const HOLD_MS = 30 * 60_000
const shares = { who: "", jobs: new Map<string, Share>() }

/** The person said yes, or an earlier yes covered it: a later No under the same name does not give the share back. */
export const started = (job: string) => {
  const share = shares.jobs.get(job)
  if (share) shares.jobs.set(job, { ...share, yes: true })
}

/** A job that was refused takes nothing. */
export const release = (job: string) => {
  if (!shares.jobs.get(job)?.yes) shares.jobs.delete(job)
}

/**
 * What the plan has left once the other jobs have had their share. A share is counted from what the account said when
 * its job came, so what the account has since taken off is not taken off again.
 */
const after = (plan: number, mine: readonly string[]) => {
  const now = Date.now()
  let floor = Infinity
  let unknown = false
  for (const [job, share] of shares.jobs) {
    if (now - share.at > HOLD_MS) {
      shares.jobs.delete(job)
      continue
    }
    if (mine.includes(job)) continue
    floor = Math.min(floor, share.plan) - share.need
    unknown ||= share.need === Infinity
  }
  return { left: Math.max(0, Math.min(plan, floor)), unknown }
}

/** Who pays: pieces our connector makes come from the account, whatever model the chat runs on; helpers from their model's. */
export const payer = (input: { readonly provider?: string; readonly pieces: boolean }) => {
  if (input.pieces || input.provider === undefined || input.provider === ACCOUNT) return "account"
  return local(input.provider) ? "local" : "key"
}

type Job = {
  readonly provider?: string
  readonly pieces: boolean
  /** What the whole job costs, and whether every part of it has a price. */
  readonly price?: { readonly usd: number; readonly known: boolean }
  /** The job's own name, under which its share of the plan is counted. */
  readonly job?: string
  /** The script run a paid call belongs to: the script's share already holds it. */
  readonly run?: string
}

/**
 * Which purse pays for a job, and what is left in it. When the account cannot be read, or not in time, there is no
 * answer: neither who pays nor what is left is guessed.
 */
export const read = (input: Job): Effect.Effect<Purse | undefined> =>
  Effect.gen(function* () {
    const pays = payer(input)
    if (pays === "local") return { kind: "local" as const }
    if (pays === "key")
      return { kind: "key" as const, ...(input.provider === undefined ? {} : { provider: input.provider }) }
    const found = yield* account
    return found === undefined ? undefined : purse(found, input)
  })

/**
 * The plan pays only what its credits cover: a job whose whole known price they reach. Without a known price nobody can
 * say where the plan ends, so it counts as credit, except on an account with no credit to spend: there only the plan can
 * pay. Everything else comes out of RHOBEAR credit.
 */
const purse = (found: Account, input: Job): Purse => {
  const need = input.price?.known === true ? Math.round(input.price.usd * CREDITS) : undefined
  if (shares.who !== found.who) {
    shares.who = found.who
    shares.jobs.clear()
  }
  const script = input.run === undefined ? undefined : `big:${input.run}`
  // With no credit there are no dollars to guard: what the account says of the plan is enough.
  const counted = found.plan !== undefined && found.credit > 0
  const plan =
    found.plan === undefined || !counted
      ? { left: found.plan ?? 0, unknown: false }
      : after(found.plan, [input.job, script].filter((one) => one !== undefined))
  const covered = plan.left > 0 && (need === undefined ? found.credit <= 0 : plan.left >= need)
  // Counted also where credit pays: the job takes what is left of the plan first.
  if (counted && input.job !== undefined && !(script !== undefined && shares.jobs.has(script))) {
    const share = shares.jobs.get(input.job)
    shares.jobs.set(input.job, {
      ...share,
      need: Math.max(share?.need ?? 0, need ?? Infinity),
      plan: share?.plan ?? found.plan!,
      at: Date.now(),
    })
  }
  if (covered) return { kind: "plan", left: plan.left, unit: "credits" }
  // Where nobody can say how far the plan gets, the card says it pays first, and then the credit.
  const first =
    (found.plan ?? 0) > 0 && (plan.unknown || (need === undefined && !input.pieces && plan.left > 0))
  return { kind: "credit", left: found.credit, unit: "dollars", ...(first ? { planFirst: true } : {}) }
}

const account: Effect.Effect<Account | undefined> = Effect.suspend(() =>
  Effect.tryPromise({
    try: async (): Promise<Account | undefined> => {
      const credential = await readCloudCredential(systemVault({ home: rhoHome() }), rhoHome())
      if (!credential) return undefined
      const who = credential.url + "\n" + credential.token
      const now = Date.now()
      if (kept !== undefined && kept.who === who && now - kept.at < KEEP_MS) return kept.account
      const [plan, credit] = await Promise.all([
        planCredits(credential.url, credential.token),
        accountCredit(credential.url, credential.token),
      ])
      const found = { who, ...(plan ? { plan: plan.left } : {}), credit: credit.balanceUsd }
      // A failed read throws before this, so it is not kept: the next question asks the account again.
      kept = { at: now, who, account: found }
      return found
    },
    catch: () => undefined,
  }).pipe(
    Effect.timeout(WAIT),
    Effect.orElseSucceed(() => undefined),
  ),
)
