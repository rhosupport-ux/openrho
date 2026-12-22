---
name: honest-commerce
description: How to sell without tricks, and the rules for every money screen (web, phone, desktop, CLI, email) - the six dark patterns never to use (trial traps, fake social proof, disguised ads, nagging, decoys, fake closes) and their honest replacements, plus the trust rules: custom amounts with a stated minimum, one unit per kind of buyer, one cart, the loop back after paying, sales and "was" prices, subscriptions, reminders and cancel (California auto-renewal law), refunds, and sell-by-results copy. Load before you build or write any pricing page, checkout, cart, upsell, trial, sale, subscription, cancel flow, paywall, permission prompt or purchase email, or when someone asks to "make it convert better".
---

# Honest commerce

Six tricks shops use: the trial trap, fake social proof, the disguised ad, nagging, the decoy and the fake close.
People who feel tricked don't come back and do tell others; for a small company trust is the margin. Some of these
are also law. **This skill is not legal advice: before a new paid plan, trial or sale goes live, check the current
law for the places the product sells.**

## 1. The six tricks and what to do instead
| Trick | What it looks like | The honest rule |
|---|---|---|
| **Trial trap** | "7 days free", day 8 quietly charges $79.99 | **Warn before you charge:** the charge date and amount are on the screen where the card is taken; a reminder goes out before any trial converts (2 days before for short trials; California requires 3-21 days before for trials over 31 days); cancel online in the same place they signed up |
| **Fake social proof** | "38 people viewing", "Emma just bought one" (random numbers) | **Proof must be real:** real counts from the product's data, real reviews people can read, with dates. No live-activity tickers. Fake reviews and fake social indicators are illegal in the US (FTC rule on reviews and testimonials, 2024) and the EU |
| **Disguised ad** | the huge "Download" button is an ad; the real one is a tiny link | **Never dress an ad or upsell as a button or content.** The thing the person came for is the biggest button; any promotion is labelled as one |
| **Nagging** | "Turn on notifications?" "Not now" … again and again, no "never" | **Take no for an answer:** ask once, in context, with "Don't ask again"; respect it across devices |
| **Decoy** | medium popcorn $6.50, large $7: medium exists to make large look cheap | **Don't add options to steer.** Every plan must be one a real person would pick; show the unit price (per build, per 1,000 pages, per million characters) so people can compare |
| **Fake close** | the X is painted into the ad; tapping it opens the offer | **Close means close:** a real close control, 44 px target, top corner, Escape works, the backdrop tap works; it never navigates |

## 2. More patterns never to use
- **Pre-ticked boxes** for add-ons, newsletters, donations, insurance. Opt-in is unticked.
- **Confirmshaming:** "No thanks, I don't like saving money". The decline is "No thanks".
- **Drip pricing:** fees that appear at the last step. The total shown first is the total paid (tax shown as soon as
  the address is known).
- **Fake urgency:** countdowns that reset, "only 2 left" when supply is unlimited. A sale may end; if it does, it
  really ends at the time shown.
- **Roach motel:** easy in, hard out. Cancel is as easy as signing up (§5).
- **Hidden auto-renew:** renewal terms sit next to the pay button, not three pages back.
- **Forced continuity at a higher price:** a promo price that renews higher says so, with the date and the new price.

## 3. Money rules that build trust
- **Custom amounts** wherever money is added (a wallet, credits, prepaid funds): quick-pick buttons are fine, but
  a free amount field is required, with the minimum stated next to it. The checker reads the minimum from
  `window.COMMERCE_MIN_AMOUNT` when the shop has one.
- **One unit per kind of buyer.** People on a plan see one unit (credits, minutes, projects); developers buying API
  usage see the price per unit of work. Never mix the two on one page.
- **Say what a typical job costs,** in the buyer's terms ("a typical report uses about 3 credits"), before they pay.
- **Free is free:** a free tier is never presented as a trial, and sign-in is never a paywall for something free.
- **One cart:** product pages sell one product; the cart is where things meet, with one total and the saved details
  on top.
- **After paying, loop back:** return to the page they came from with the success state, and offer the next thing
  that fits what they bought. Never a dead end.
- **Sell results, not units:** show it working first; prices come after. No billing machinery in sales text.

## 4. Sales and "was" prices
- A sale shows the real previous price and the real end time. "Was" means the price people actually paid recently,
  not a price nobody paid.
- EU (when selling there): an announced reduction must show the **lowest price in the 30 days before** the reduction
  as the reference (Price Indication Directive, art. 6a). Apply the same honesty everywhere so one page serves all markets.
- No sale that never ends. When it ends, the page changes at that time on its own.

## 5. Subscriptions, reminders, cancel
California's automatic renewal law (amended, in force for contracts from 1 July 2025) is the strictest common bar
in the US, so build to it everywhere:
- **Before taking the card:** say it renews until cancelled, the renewal length, the amount and frequency, how to
  cancel, and get **express consent** (an unticked box or a clearly worded button), on the payment screen itself.
- **After signing up:** an acknowledgement they can keep (email) with the terms and how to cancel.
- **Reminders:** for a term of a year or more, a notice **15-45 days before renewal**; for a free or discounted
  trial over 31 days, **3-21 days before it ends**; a fee change, **7-30 days before**; and an **annual reminder**,
  sent the way they signed up or usually get in touch.
- **Cancel:** online if they joined online, at will, in the same place; a retention offer may be shown only next to
  a clear "Cancel" that still works in one tap. Cancel takes effect as stated (end of the paid period), with a
  confirmation.
- The federal FTC "click-to-cancel" rule was vacated by the Eighth Circuit in July 2025, but ROSCA and state laws
  (California, New York and others) still apply: the rules above already meet them. Re-check before launch.
- App stores: subscriptions sold in iOS and Android apps follow the store's own rules (Apple App Review 3.1.2,
  Google Play subscriptions policy), including showing the price and term before purchase.

## 6. Permissions and data are commerce too
Asking for notifications, contacts, location or tracking is asking for something of value: ask in context with the
reason, once, with "Don't ask again" (ui-states skill §7). Never bundle consent into terms; cookie choices default to
the most private option.

## 7. Copy
- Price lines are short and true: "Price: free. Period.", "A typical report uses about 3 credits".
- No invented testimonials, user counts or logos. "Join the community" instead of a fake crowd.
- Say who sells it: the legal company name in the footer and on receipts.

## 8. Verify before you say done
1. Run `node ../design-rules/run.mjs <page> --only commerce,ux` on every money screen (pricing, cart, checkout, upsell, cancel, settings). It
   flags: live-activity and scarcity text; countdown timers; pre-ticked boxes near prices; confirmshaming declines;
   amount entry without a free field, or below the shop's stated minimum; trial or renewal wording with no charge date or
   amount nearby; a close control smaller than 24 px.
2. Walk the flow as a buyer: is the first total the final total? Can you cancel in as many taps as it took to sign up?
3. Read every number on the page and name where it comes from. If you can't, remove it.

## Sources
Harry Brignull, Deceptive Patterns (deceptive.design, the pattern catalogue); FTC, "Bringing Dark Patterns to
Light" (2022) and the Rule on the Use of Consumer Reviews and Testimonials (2024); ROSCA (15 U.S.C. 8401-8405);
Eighth Circuit, Custom Communications v. FTC (8 July 2025, Negative Option Rule vacated); California Business and
Professions Code 17600-17606 as amended by AB 2863 (in force 1 July 2025; Attorney General consumer alert);
EU Directive 98/6/EC art. 6a (Omnibus Directive 2019/2161, prior price); EU Digital Services Act art. 25 (dark
patterns); Iyengar and Lepper on choice, Ariely on the decoy effect. Checker tested on 11 planted tricks (all caught) with honest controls passing.
