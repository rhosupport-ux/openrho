import { expect, test } from "bun:test"
import type { ProviderAccount } from "./accounts"
import {
  availableProviders,
  createSettingsProvidersState,
  providerAccountView,
  transitionSettingsProviders,
  type SettingsProvidersEffect,
  type SettingsProvidersEvent,
  type SettingsProvidersState,
} from "./machine"

type Item = { readonly id: string }

const openai = { id: "openai" }

const openrho = { id: "openrho" }

const consoleGoogle = { id: "console-google" }

const work: ProviderAccount = { type: "credential", id: "cred_work", label: "Work", method: "oauth" }

const personal: ProviderAccount = { type: "credential", id: "cred_personal", label: "Personal", method: "oauth" }

// The Console list before a switch, and the transient catalog in which the workspace providers dropped.
const before = [openrho, consoleGoogle, openai]

const transient = [openai]

const activate = (catalog: readonly Item[], account = personal): SettingsProvidersEvent<Item> => ({
  type: "account.activate.requested",
  integrationID: "opencode",
  providerName: "OpenRho",
  account,
  activeCredentialID: work.id,
  catalog,
})

const remove = (catalog: readonly Item[]): SettingsProvidersEvent<Item> => ({
  type: "account.remove.requested",
  integrationID: "opencode",
  providerName: "OpenRho",
  account: work,
  final: false,
  catalog,
})

function replay(events: SettingsProvidersEvent<Item>[], state = createSettingsProvidersState<Item>()) {
  return events.reduce<{ state: SettingsProvidersState<Item>; effects: SettingsProvidersEffect[] }>(
    (current, event) => {
      const result = transitionSettingsProviders(current.state, event)

      return { state: result.state, effects: [...current.effects, ...result.effects] }
    },
    { state, effects: [] },
  )
}

test("the dialog's late catalog refresh does not unfreeze the list while an account switch runs", () => {
  const switching = replay([
    { type: "dialog.opened", catalog: before },
    { type: "dialog.closed", attempt: 1 },
    activate(transient),
    { type: "dialog.refresh.settled", attempt: 1 },
  ])

  expect(switching.effects).toEqual([
    { type: "dialog.open", attempt: 1, provider: undefined },
    { type: "catalog.refresh", attempt: 1 },
    {
      type: "account.activate.run",
      attempt: 2,
      integrationID: "opencode",
      providerName: "OpenRho",
      account: personal,
    },
  ])
  expect(availableProviders(switching.state, transient)).toEqual(before)
  expect(providerAccountView(switching.state).busy).toBe(true)

  const settled = transitionSettingsProviders(switching.state, { type: "account.settled", attempt: 2 }).state
  expect(availableProviders(settled, transient)).toEqual(transient)
  expect(providerAccountView(settled).busy).toBe(false)
})

test("a finished account action does not unfreeze the list behind an open connect dialog", () => {
  const open = replay([activate(before), { type: "dialog.opened", provider: "anthropic", catalog: transient }])

  expect(open.effects.at(-1)).toEqual({ type: "dialog.open", attempt: 2, provider: "anthropic" })

  const settled = replay([{ type: "account.settled", attempt: 1 }], open.state)
  expect(availableProviders(settled.state, transient)).toEqual(before)
  expect(providerAccountView(settled.state).busy).toBe(false)

  const closed = replay(
    [
      { type: "dialog.closed", attempt: 2 },
      { type: "dialog.refresh.settled", attempt: 2 },
    ],
    settled.state,
  )

  expect(closed.state.status).toBe("live")
  expect(availableProviders(closed.state, transient)).toEqual(transient)
})

test("a closed dialog's refresh does not release a dialog opened after it", () => {
  const second = replay([
    { type: "dialog.opened", catalog: before },
    { type: "dialog.closed", attempt: 1 },
    { type: "dialog.opened", catalog: transient },
  ]).state

  expect(transitionSettingsProviders(second, { type: "dialog.refresh.settled", attempt: 1 }).state).toBe(second)
  expect(transitionSettingsProviders(second, { type: "dialog.closed", attempt: 1 }).state).toBe(second)
  expect(availableProviders(second, transient)).toEqual(before)
})

test("an account action closes a rename and blocks renames and other account actions until it settles", () => {
  const renaming = replay([{ type: "account.rename.started", credentialID: work.id }]).state
  expect(providerAccountView(renaming)).toEqual({ busy: false, renaming: work.id })

  const busy = transitionSettingsProviders(renaming, activate(before)).state
  expect(providerAccountView(busy)).toEqual({ busy: true, renaming: undefined })

  for (const event of [
    { type: "account.rename.started", credentialID: work.id },
    activate(before),
    remove(before),
    { type: "account.settled", attempt: 99 },
  ] satisfies SettingsProvidersEvent<Item>[])
    expect(transitionSettingsProviders(busy, event)).toEqual({ state: busy, effects: [] })

  const done = transitionSettingsProviders(busy, { type: "account.settled", attempt: 1 }).state
  expect(done).toEqual({ status: "live", nextAttempt: 2, renaming: undefined })
  expect(transitionSettingsProviders(done, remove(before)).effects).toEqual([
    {
      type: "account.remove.run",
      attempt: 2,
      integrationID: "opencode",
      providerName: "OpenRho",
      account: work,
      final: false,
    },
  ])
})

test("switching to the account that is already active starts nothing", () => {
  const live = createSettingsProvidersState<Item>()

  expect(transitionSettingsProviders(live, activate(before, work))).toEqual({ state: live, effects: [] })
})
