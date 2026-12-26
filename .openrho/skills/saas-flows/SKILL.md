---
name: saas-flows
description: Recipes for the five flows every software product needs - sign-up and sign-in, settings, pricing, checkout and cancel - with what each screen must contain, its states, the honest-commerce rules that apply, and how it lays out at 390 and 1440 px. Load before you build or review any of these screens, a paywall, an account page or an onboarding flow.
triggers: ["sign up", "sign in", "login", "log in", "settings page", "settings", "pricing page", "checkout page", "cancel flow", "onboarding"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# The flows every product needs

- **Sign up and sign in are one door.** Ask for an email, or offer the provider's official button; everything else can wait. An unknown email signs up.
- **Code screen:** one field with `inputmode="numeric" autocomplete="one-time-code"`, the address it went to, a way to change it, and when it can be sent again.
- **Passwords,** if any: allow paste and managers, a show button, rules before typing.
- **Settings:** grouped by what people come to change: Profile, Security, Notifications, Billing, Team, Danger zone. Switches save at once and say "Saved"; text saves with a button. Deleting sits at the bottom and names the thing.
- **Pricing:** what it does first, then two to four plans in the same order of rows, one recommended, the real yearly saving in money, and answers to the fears: cancel, data, contract.
- **Checkout:** one short column: summary, contact, payment, using the provider's own fields and wallet buttons. A second tap never charges twice; a declined card keeps everything typed.
- **Cancel:** Settings, Billing, one clear button. Say when access ends and what they keep, confirm it, and offer Resume until then.
- **Every step** has its loading, wrong and done state.
- **Phone:** the button stays above the keyboard. **Desktop:** a column about 400 px wide.

`FULL.md` has each screen in detail. Money screens also follow `honest-commerce`.
