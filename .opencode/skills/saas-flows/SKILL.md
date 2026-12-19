---
name: saas-flows
description: Recipes for the five flows every software product needs - sign-up and sign-in, settings, pricing, checkout and cancel - with what each screen must contain, its states, the honest-commerce rules that apply, and how it lays out at 390 and 1440 px. Load before you build or review any of these screens, a paywall, an account page or an onboarding flow.
---

# SaaS flows

Five flows decide whether people trust a product: getting in, changing things, seeing the price, paying and
leaving. Each recipe below is the minimum a real product ships. Load `ui-states` and `honest-commerce` with this
skill; `ux-laws` for the layout. Check each screen with `node ../design-rules/run.mjs <page>`.

## 1. Sign-up and sign-in
- **One screen, one job.** Ask only for what this step needs: an email, or one tap with a platform's sign-in button
  (use the provider's official button, never a restyled copy). A name, a company or a role can wait until they are
  needed (Parkinson's law, `ux-laws` §3).
- **Passwordless first** where you can (a magic link or a one-time code); if there is a password, show its rules
  before typing, allow paste and password managers (`autocomplete="new-password"` on sign-up,
  `current-password` on sign-in), and give a show/hide toggle.
- **The code screen:** `inputmode="numeric"`, `autocomplete="one-time-code"`, one field (not six boxes that break
  paste), a resend link that says when it can be used again, and the email it went to with a way to change it.
- **Sign-up and sign-in are one door:** an unknown email signs up, a known one signs in; never "account not found"
  as a dead end.
- **States:** a wrong code (say so under the field, keep it), an expired link (offer a new one in one tap), too
  many tries (say when to try again), offline, and success that lands them where they were going.
- **Consent is separate and unticked:** terms by a link next to the button ("By continuing you agree to…"),
  marketing email by its own unticked box.
- Phone: the button sits above the keyboard; nothing on this screen scrolls. Desktop: a centred column of about
  400 px, with the product's picture or a real screenshot beside it if there is room, never a stock photo.

## 2. Settings
- **Group by what people come to change,** not by the database: Profile, Account and security, Notifications,
  Billing, Team, Danger zone. Each group is its own section with a heading; on desktop a side list, on a phone a list
  that opens each group.
- **Save model, one per screen:** toggles and pickers save at once (show "Saved" in a polite live region); text
  fields save with an explicit button that is disabled only while saving, never to hide errors.
- **Destructive actions live at the bottom** (Danger zone), each with its consequence in plain words, and a
  confirmation that names the thing ("Type the project name to delete it"). Prefer undo over confirm for reversible
  ones.
- **Notifications:** one row per kind of message with the channel switches beside it; a single "Pause all".
- **Security:** sign-in methods, active sessions with "Sign out everywhere", two-step setup with recovery codes the
  person must save before it turns on, and data export. Account deletion is self-serve.
- **States:** loading as a skeleton of the real layout, a failed save that keeps the edit, a field someone cannot
  change with the reason (role, plan) and who can.

## 3. Pricing
- **Lead with what it does,** a short demo or a real screenshot, then the plans. Prices come after the proof.
- **Two to four plans,** one marked "Recommended" because most people should pick it, not because it pays most
  (no decoys, `honest-commerce` §1). Same rows in the same order in every plan so they can be compared; the unit
  price on each ("$0.02 a page"); the free tier is called free, not a trial.
- **Monthly and yearly:** a switch that shows the real saving in money, with yearly prices stated per year as well
  as per month.
- **Usage pricing:** a slider or a calculator that turns their usage into a monthly total, and a custom amount
  field for prepaid credit (`honest-commerce` §3).
- **FAQ** under the plans answers the real fears: can I cancel, what happens to my data, is there a contract, how
  does billing work.
- Phone: plans stack with the recommended one first and the comparison table behind "Compare plans". Desktop: plans
  side by side, the table below.

## 4. Checkout
- **The first total is the final total.** Taxes as soon as the address is known, no fees at the last step.
- **One column, short:** the order summary first (what, how much, how often), then contact, then payment; on desktop
  the summary sits on the right and stays in view. Use the payment provider's hosted fields or wallet buttons
  (Apple Pay, Google Pay, Link) so card data never touches the page.
- **Renewal terms next to the pay button,** in full: it renews until cancelled, how often, how much, and how to
  cancel (`honest-commerce` §5). The button says what it does: "Pay $19 and start".
- **States:** card declined (say why if the provider says, keep everything typed), 3-D Secure in a sheet, slow
  payment with progress, offline, and a double tap that never charges twice (disable after the first tap, and make
  the server call idempotent).
- **After paying:** a specific success ("Paid $19. Your plan is active until 20 January"), a receipt by email, and
  the way back to where they came from with the new thing unlocked.

## 5. Cancel
- **As easy as signing up:** online, in Settings → Billing, in as many taps as it took to join. One clear "Cancel
  plan" button.
- **Say what happens:** the date access ends, what they keep (data, exports, the free tier), and what stops.
- **One retention offer at most,** shown beside a "Cancel" that still works in one tap; never a maze, a call, or a
  chat agent as the only way out. An optional "why are you leaving" with skip.
- **Confirm it:** a success state and an email that says it is cancelled and when it ends. A "Resume plan" button
  until then.
- Pause and downgrade are offered as choices, never as the default path that hides cancel.

## Verify before you say done
1. Walk each flow as a new person at 390 px, then at 1440: count the taps to sign up and to cancel; they should be
   close.
2. `node ../design-rules/run.mjs <page> --only ux,commerce,type` on each screen. Fix or justify each finding.
3. `node ../ui-states/states_harness.mjs <url> --api "<the screen's API>"` on sign-in, settings and checkout.
4. Read every number aloud and name where it comes from; remove any you cannot.
