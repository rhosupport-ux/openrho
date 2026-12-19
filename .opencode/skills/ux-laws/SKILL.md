---
name: ux-laws
description: The laws of UX as working rules for screens (web, phone, desktop, CLI) - what each law predicts, how to apply it, and where people misuse it. Grouping (proximity, common region, similarity, uniform connectedness, closure, figure and ground), choosing (Hick, choice overload, Von Restorff, serial position, defaults), effort (Fitts, Parkinson, Tesler, Doherty, goal gradient, Zeigarnik, peak-end), memory (Miller and working memory, Jakob, mental models) and attention (banner blindness). Load before you lay out a screen, a pricing page, a form, a menu or a flow, or when a page "doesn't sell", people miss something, or a choice feels heavy. Includes a browser checker for competing primary actions, missing autofill, carousels with no peek, overloaded choice groups and ad-like warnings.
---

# The laws of UX, as rules

A law is a prediction about people, not a style; each
one here says what it predicts, what to do, and **where it breaks**, because half of these are quoted wrong.
Laws already covered elsewhere point there.

## 1. Grouping: what belongs together (Gestalt)
| Law | Predicts | Do | Misuse |
|---|---|---|---|
| Proximity | things close together read as one group | space inside a group about half the space between groups (corners-spacing skill §3) | equal gaps everywhere, so nothing groups |
| Common region | a shared boundary groups more strongly than nearness | a card, platter or tinted area around what belongs together (the platters of a phone control panel) | boxes around everything, which groups nothing |
| Similarity | same look = same kind | every clickable thing looks clickable the same way; every status uses the same chip | a link styled like body text; two button styles for the same action |
| Uniform connectedness | things joined by a line read as one path | connect the steps of a flow (a line through the stepper, a timeline) | connecting things that aren't a sequence |
| Closure | the eye completes what is cut off | let about a third of the next card **peek** in a sideways row: the cut edge says "there's more" (about a third works well) | a row that fits the screen exactly looks complete, so nobody scrolls |
| Figure and ground | the eye splits a screen into front and back | dim and blur what is behind the focus (depth-light skill §4) | a dialog over a page that still shouts |
| Prägnanz | the eye prefers the simplest reading | simple shapes, aligned edges; one idea per screen | decoration that adds shapes to parse |

## 2. Choosing: how many options, which one first
- **Hick's law:** decision time grows with the number **and similarity** of choices (logarithmically). So group and
  label choices, and split rare ones off; it does not mean "fewer buttons always". It applies to unfamiliar choices;
  experts scanning a known menu are fast at any size.
- **Choice overload:** the famous jam study (Iyengar and Lepper, 2000): 24 jams, 3 % of the people who stopped
  bought; 6 jams, 30 %. **But** later meta-analyses found the effect is inconsistent (average near zero): it shows
  up when options are hard to compare, the person has no clear preference, or the stakes feel high. So: **show 3 or
  so options up front with one recommended**, make them easy to compare (same rows, same order), and put the rest
  behind "Show all". Don't cut options people need.
- **Von Restorff (isolation):** the one thing that looks different gets remembered and pressed. **One primary
  action per view.** Two highlighted buttons cancel out; a highlighted "Recommended" plan works only if it is the
  only one.
- **Serial position:** people remember the first and last items best. Put the most important nav items at the ends;
  put the key line of a long list first.
- **Defaults** are a choice made for the person: pre-select the option most people should pick (and that is good for
  them, not us: honest-commerce skill). A default that costs them money is a dark pattern.
- **Decoy effect:** adding an option only to make another look cheap is banned (honest-commerce skill).

## 3. Effort: make the work smaller
- **Fitts's law:** time to hit a target grows with distance and shrinks with size. Big targets for frequent
  actions, near where the hand already is (thumb zone on phones, the bottom of the screen); destructive actions
  small and away from the primary. Screen edges and corners are infinitely deep for a mouse. Target minimums:
  corners-spacing skill §5.
- **Parkinson's law:** a task swells to fill the time it's given, so **shrink the task.** Typing an address takes
  about 30 keys; a postcode then a tap on the address takes 7. Fill in what you know (`autocomplete`,
  address lookup, the signed-in identity, the last choice), never ask twice.
- **Tesler's law (conservation of complexity):** some complexity can't be removed, only moved. Move it to us (the
  system), not to the person: we parse the date they typed, not they match our format.
- **Doherty threshold:** productivity soars when the system answers within about 400 ms. Under it, people stay in
  flow; over it, show something (ui-states skill §2) or answer optimistically.
- **Goal gradient:** people speed up as they near a goal. Show progress ("2 of 3"), and start them partway (a
  first step already done counts: the profile is "40 % complete" because they signed in).
- **Zeigarnik effect:** unfinished tasks stay on the mind. Show what's unfinished ("Your draft is half done:
  continue"), save drafts; but don't nag (honest commerce: take no for an answer).
- **Peak-end rule:** people judge an experience by its most intense moment and its end. Make the end good (the
  success state, the loop back after paying); fix the worst moment first.
- **Postel's law:** be liberal in what you accept (spaces in card numbers, lowercase postcodes, pasted phone
  numbers), strict in what you send.

## 4. Memory and expectation
- **Miller's 7 ± 2** is about short-term memory span, **not** a limit on menu items or nav links (a common misuse).
  The real rule: don't make people **remember** things between screens. Show the code they need to type on the
  screen where they type it; keep the order summary visible at checkout.
- **Working memory and chunking:** break long strings into chunks (card numbers 4-4-4-4, keys in groups), long
  forms into short steps, long pages into sections with headings.
- **Jakob's law:** people spend most of their time on other products and expect ours to work the same. Use the
  conventions (logo top-left goes home, cart top-right, swipe back, Ctrl+K search); innovate in what we sell, not in
  where the buttons are.
- **Mental models:** design to the model people bring (a "balance" goes down when you spend; a "folder" contains
  files). When ours differs, show it, don't explain it.
- **Aesthetic-usability effect:** people forgive small problems in things that look good, which also hides problems
  from testing: test with tasks, not opinions.

## 5. Attention
- **Banner blindness (selective attention):** people skip anything that looks like an ad. A warning styled as a
  bright banner is skipped; the same text styled like content in the feed gets read. **Never make
  important things look like ads** (bright full-width strips, image-like boxes, the right rail). Put critical
  information inline, where the task is, in the product's own type.
- And the reverse (honest commerce): never dress an ad or upsell as content or as a button.
- **Occam's razor and Pareto:** among designs that work, the simpler wins; about 80 % of use comes from about 20 % of
  features: make that 20 % effortless before polishing the rest.

## 6. CLI and voice
The same laws hold: Hick (few top-level commands, grouped subcommands), defaults (sensible flags), Jakob (`--help`,
`-v`, `--json` like everyone else), Doherty (print something within 400 ms), Parkinson (infer what you can from the
repo and config), banner blindness (no ASCII-art banners around warnings: put the warning on the line that matters).
Voice agents: Miller and working memory dominate: at most three options per spoken menu, the most likely
first, and repeat the choice back.

## 7. Verify before you say done
1. Run `ux_check.js` (in this skill's folder) in the page: `node ../design-rules/run.mjs index.html --only ux`. It flags: more than one primary-looking action in the same view
   (Von Restorff); known fields with no `autocomplete` (Parkinson); sideways rows whose last visible card ends
   flush with the edge (closure: no peek); choice groups with more than 7 options and no recommendation (choice
   overload); bright full-width banners that carry warnings (banner blindness). Each row is a prompt to look, not
   an automatic fail: justify or fix.
2. The five-second test: show the screen for five seconds; ask what it is for and what to press. If the answer isn't
   the one primary action, the hierarchy is wrong.
3. Count the keys and taps for the main task, then remove some.

## Sources
Jon Yablonski, Laws of UX (lawsofux.com and the book); Hick (1952) and Hyman (1953); Fitts (1954); Miller (1956);
Iyengar and Lepper (2000), "When choice is demotivating"; Scheibehenne, Greifeneder and Todd (2010), "Can there ever
be too many options? A meta-analytic review of choice overload"; Chernev, Böckenholt and Goodman (2015), choice
overload moderators; Nielsen Norman Group on banner blindness and Jakob's law; Doherty and Thadani (1982, IBM, the
400 ms threshold); Kahneman's peak-end research; Gestalt principles (Wertheimer; Palmer and Rock on common region and
uniform connectedness). Checker tested on 6 planted faults (two primaries, email without autocomplete or type, a flush row, 9 plans with no pick, a red warning banner): all caught; the controls passed.
