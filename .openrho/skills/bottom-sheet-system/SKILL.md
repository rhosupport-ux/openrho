---
name: bottom-sheet-system
description: Decides whether a UI task should open in a bottom sheet, a modal, a desktop side drawer, or a new screen, then builds an accessible bottom sheet and responsive desktop drawer using your design tokens with exact values - three snap heights (peek 15%, half 50%, full 92%), dismiss by flick speed (0.5 px/ms) or by dragging past 50%, a desktop drawer between 320 px and 40% of the window, and one sheet at a time (replace content, never stack). Use when asked to "add a bottom sheet", "make this a sheet", "should this be a modal or a sheet", "edit X without leaving the page", "add a drawer / side panel", "the sheet feels wrong / gets stuck / won't close", "sheet on mobile, drawer on desktop", "stacked sheets", "snap points", or "detents", or to design, review, or fix any panel that slides up from the bottom or in from the side.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
---

# Bottom sheet system

A bottom sheet is not one component. It is five rules that work together:

1. **Context**: use a sheet when the person still needs to see the page. Use a modal only to stop them.
2. **Snap points**: a sheet rests at exactly three heights. Nothing in between.
3. **Velocity**: a quick flick sends it one height down, and closes it from its lowest height. A slow drag closes it only
   when it is pulled more than half way below its lowest height.
4. **Drawer width**: on desktop it becomes a right-side drawer, at least 320 px and at most 40% of the window.
5. **No stack**: only one sheet is open at a time. A next step replaces the sheet's content.

You will (1) pick the container, (2) plan what each height shows, (3) build the sheet with the exact values
below, (4) build the desktop drawer, (5) handle nested steps, and (6) check everything in the list at the end.

Working code (HTML/CSS/JS for web and mobile web views, plus React Native notes) is in
[reference/recipes.md](reference/recipes.md), using the CSS custom properties and base surface classes in
[reference/tokens.css](reference/tokens.css). Map those `--ds-*` tokens to your design tokens (or load
`reference/tokens.css` directly if your app does not have them yet). The release logic, with its self-checks, is
[reference/decide-release.js](reference/decide-release.js). Use those values; do not invent arbitrary numbers.

Numbers in **bold** are core system measurements; plain numbers are defaults from published platform and
accessibility guidelines (listed in [reference/sources.md](reference/sources.md)). In code, every number comes
from a design token (`var(--ds-...)`); the numbers here are written out so you can verify the result.

---

## Step 0. Set up (once per app)

1. Load your design tokens (or [reference/tokens.css](reference/tokens.css)) before the sheet stylesheet so every
   sheet, drawer, spacing, layer, and motion token exists on `:root`.
2. Verify that all sheet and drawer tokens from [reference/tokens.css](reference/tokens.css) are defined:
   `--ds-sheet-peek`, `--ds-sheet-half`, `--ds-sheet-full`, `--ds-sheet-dismiss`, `--ds-motion-flick`,
   `--ds-motion-spring-settle`, `--ds-motion-spring-settle-duration`, `--ds-width-drawer-min`,
   `--ds-width-drawer`, `--ds-width-drawer-max`, plus your spacing, radius, tap-target, layer, scrim, and
   duration/easing tokens. If your design system already defines equivalents under its own prefix, alias `--ds-*`
   to your design tokens in one token file.
3. **Tokens only.** Every duration, curve, distance, size, and colour in sheet code is a `var(--ds-...)` (or read
   from computed CSS variables in JS). A raw number like `320ms`, `0.5`, or `440px` hardcoded inside component
   code is a bug.

---

## Step 1. Pick the container

Ask one question about the task: **"While doing this, does the person still need to see the page?"**

Go top to bottom in this table. Stop at the first row that matches.

| If the task... | Use | Example |
|---|---|---|
| destroys data, costs money, or can't be undone, and needs a yes/no | **Modal** (centered dialog, page dimmed behind it) | "Delete account?", "Cancel subscription?", "Discard changes?" |
| is long, has many steps (4+), or needs the whole screen (camera, photo editor, writing a long message) | **New screen** (full-screen page), not a sheet | checkout flow, compose email |
| needs the page to stay visible (edit one thing on it, pick an option for it, see details of one item, filter a list) | **Bottom sheet** on a phone, **side drawer** on desktop | edit delivery address on an order, choose a size, filter results |
| is a short message with no input | Not a container. Use a toast or inline message. | "Address saved" |

Rules for this step:
- A modal **hides context**: the page goes dark and can't be read. Use it only when that is the point, to
  stop the person and make them decide.
- A stop is a centered dialog: `.ds-dialog.ds-float` over `.ds-scrim`, width `--ds-width-form`.
- A side drawer on a phone is the **wrong screen**: it covers most of a narrow screen and reads as a menu.
  On a phone, use the bottom sheet.
- A bottom sheet **keeps context**: the top of the page stays visible above it.
- Write down your choice and the one-sentence reason, for example: "Edit address: bottom sheet, because they
  need to see the order while editing."

If the answer is Modal, New screen, or Not a container, stop here; this skill is only about sheets and drawers.

Where a destructive action lives: keep it on the page (or in the page's "..." menu), not inside the sheet. It
opens a modal over everything. Example: "Delete recipe" is a destructive button at the bottom of the page.

Save or apply live? Decide now, it changes Step 3:
- The sheet holds only choices (toggles, a segmented control, a stepper, a list to pick from): apply each
  change **live** as it is made. No Save button, no "Discard changes?" guard.
- The sheet holds typed fields (name, address, a note): use a **Save** button pinned at the bottom, and the
  "Discard changes?" guard.

## Step 2. Plan the three heights

A sheet rests at only these heights. Heights are the sheet's height as a share of the visible screen
(viewport) height. Tokens: `--ds-sheet-peek`, `--ds-sheet-half`, `--ds-sheet-full`.

| Name | Height | What it shows |
|---|---|---|
| peek | **15%** | The sheet's title row plus one line that sums up its content, for example "Delivery · 18 Mill Road". No form fields. |
| half | **50%** | The main task: the form or the short list. The page's key information stays visible above. |
| full | **92%** | Everything, including long lists. Only the page's title row stays visible above (the top 8%). |

Fill in this plan before building. Write one line per height:

```
peek: <title> + <one-line summary>
half: <the form or short list>
full: <everything, including long lists>
opens at: <peek | half | full>
```

Which heights to use (go top to bottom, stop at the first match):

| If... | Heights |
|---|---|
| the content is a long list that is only useful at full height | full only (92%) |
| the sheet should stay on screen while the person goes back to the page (a map's results, a player, a filter they keep tweaking) | peek, half, full (15 / 50 / 92) |
| the content (with the keyboard closed) fits in half and has no typed fields | half only (50%) |
| anything else (a form, or content longer than half) | half and full (50 / 92). Add peek only if its one-line summary is worth keeping on screen. |

Decision points:
- Where it opens: open at **half** when the person opened it to do the task (they tapped "Edit"). Open at
  **peek** only for a sheet that is always on the page. A "full only" sheet opens at full.
- Never add a height that shows the same content as another.
- At **peek**, the page above must be usable: no scrim, and taps on the page reach the page.
- If the content is a long list that needs full height to be useful, open at **full**.
- If a text field gets focus while the sheet is at half on a phone, move the sheet to **full**, so the
  keyboard does not cover the field.
- Never let the sheet rest at a free height like 42%. "Free height" is a bug.

## Step 3. Build the sheet

Build it from token-styled surfaces. Code: [reference/recipes.md](reference/recipes.md), section "Bottom sheet".

Layout:
- The sheet is `.ds-sheet.ds-float`: floating surface, inset `--ds-space-2` (8 px) from the sides and bottom of
  the screen, all corners `--ds-radius-l` (28 px), consistent padding, layer `--ds-z-sheet`.
- A **grabber** at the top: `.ds-grab` bar (36 x 5 px) inside a `<button>` whose hit area is at least
  `--ds-tap` (44 px) tall. The grabber is a real button: tapping it (or pressing Enter/Space on it) moves to the
  next height (peek -> half -> full -> half -> peek ...). Label it "Resize sheet". With one height, the
  grabber is still shown (it signals "this can be swiped away") but tapping it does nothing.
- Drag area: the whole sheet surface, except fields and buttons, can be dragged. The grabber button is always
  draggable.
- Header row under the grabber: title on the left, close button (X, `--ds-tap` square touch area) on the right.
  When the sheet shows a nested step (Step 5), a back chevron "<" sits left of the title.
- If the sheet has a main action (Save), pin it at the bottom of the sheet: `.ds-btn.ds-primary.ds-wide`
  (the one primary button on the screen while the sheet is open).
- Behind the sheet at half and full: `.ds-scrim` (`--ds-scrim`, the light scrim that keeps context).
  A tap on it closes the sheet, unless there are unsaved changes (see dismiss below). At **peek** there is no
  scrim at all (hide it), so taps reach the page.

Snapping (Rule 2):
- While the finger drags, the sheet follows the finger 1:1 (no lag).
- Above full: resist with a rubber-band curve (`c = 0.55`):
  `stretch = (1 - 1 / (over * 0.55 / screenHeight + 1)) * screenHeight`.
- On release, decide where it goes (all distances in px, velocity in px per ms, measured over the last 100 ms
  of the drag, positive = downward):
  1. If it is a **flick** (speed above `--ds-motion-flick`, 0.5 px/ms) downward: go to the next lower height.
     From the lowest height, close.
  2. If it is a flick upward: go to the next higher height. At full, stay at full.
  3. Otherwise (a slow release):
     - If the sheet's top is now **below its lowest height**: close it if it went down more than **50%** of
       the lowest height's size; otherwise go back up to the lowest height.
     - If it is at or above its lowest height: go to the nearest of its heights (peek, half, full).
     Example: heights 15/50/92. Released at 30% -> nearest is peek (15%). Released at 85% -> full (92%).
     Released at 10% (below peek by 5 of its 15 points, which is 33%) -> back to peek. Released at 6%
     (below peek by 9 of 15 points, 60%) -> close.
- Settle on `--ds-motion-spring-settle` (no bounce, about 480 ms: hands the finger's release into a zero-overshoot
  spring; falls back to `--ds-dur-slow` with `--ds-motion-ease-out` if your tokens omit the linear spring).
- Opening (from a tap): scrim first on `--ds-motion-instant` (100 ms), then the sheet slides up on `--ds-dur-slow`
  (320 ms) with `--ds-motion-ease-out`.
- Closing (button, Escape, scrim, back): faster than opening, `--ds-motion-quick` (140 ms) with
  `--ds-motion-ease-in`.
- Animate `transform` (and the scrim's `opacity`) only, never `height` or `top`. Keep one `transition` list per
  element.

Dismiss (Rule 3): **dismiss when speed > threshold OR distance > 50%**.
- Speed: a downward flick faster than `--ds-motion-flick` (0.5 px/ms) moves the sheet one height down, and from its lowest height closes it, even if it moved only a
  little (for example, a **1.4 px/ms** flick after **80 px**).
- Distance: a slow drag closes the sheet only if it is pulled below its lowest height by more than
  `--ds-sheet-dismiss` (**50%**) of that height. For a sheet with one height, that is half the sheet: released
  **40%** of the way down **-> goes back**; released **60%** of the way down **-> closes**.
- Never use distance alone. With distance only, a quick flick does nothing and the sheet feels **stuck**.
- Also close on: the close button, Escape key, the Android/browser back gesture, and a tap on the scrim.
- If the form has unsaved changes and the person tries to close it by swipe, scrim, Escape, or back: snap the
  sheet back and ask "Discard changes?" with "Keep editing" and "Discard". This is a centered dialog
  (`.ds-dialog.ds-float` over `.ds-scrim`), because it is a stop. Use your destructive button token/style for
  "Discard".

Scrolling inside the sheet:
- Below full, the content does not scroll: any drag moves the sheet.
- At full, the content scrolls. A downward drag on content that is not at its top scrolls the content. Once
  the content is at its top, a downward drag moves the sheet.

Accessibility (from the W3C dialog pattern):
- On open, move keyboard focus into the sheet: on a phone (touch screen), to the sheet's title, so the
  keyboard does not pop up and push the sheet to full; with a mouse/keyboard, to the first field.
- Tab and Shift+Tab stay inside the sheet while it is open. Escape closes it. At **peek** the sheet is not
  modal (the page stays usable): leave Tab free there, and see the next line.
- On close, put focus back on the button that opened it.
- Give the sheet `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` pointing at its title — and set
  `aria-modal="false"` while it rests at peek, where it is a non-modal region.
- Reduced motion (check `prefers-reduced-motion: reduce` and any in-app reduced-motion toggle): no slide and no
  rubber-band. The sheet fades in and out on opacity only over `--ds-motion-instant` (100 ms), and jumps between
  heights without animation. End states stay the same.

## Step 4. Build the desktop drawer (Rule 4)

**Mobile = sheet. Desktop = drawer.** Switch at `@media (min-width: 768px)`: under 768 px it is a bottom sheet;
768 px and wider it is a drawer (use `1024px` instead if your app wants portrait tablets to keep the bottom sheet).

The drawer:
- It is the same `.ds-sheet.ds-float` element, restyled: docked to the **right**, inset `--ds-space-2` from the
  top, right, and bottom, all corners `--ds-radius-l`, layer `--ds-z-sheet`. It slides in from the right edge.
- Width: **min 320 px, max 40% of the window width**. Default **440 px**. In CSS:
  `width: clamp(var(--ds-width-drawer-min), var(--ds-width-drawer), var(--ds-width-drawer-max))`. If the
  window is so narrow that 40% is below 320 px, 320 px wins.
- Too narrow (**240 px**): the title and fields wrap, the **form breaks**.
- Too wide (**1008 px, 70%**): it covers the list, the **list is gone**.
- The page stays visible to its left (that is the point of the 40% limit). The row or item being edited
  stays highlighted in the list. While the drawer is open, a click on the page closes the drawer (with the
  "Discard changes?" guard if there are unsaved changes).
- No snap heights, no grabber. Header: title, a subtitle naming the item ("Order #1042 · Sam Ortiz"), close X.
  Fields stacked one per row. Cancel (`.ds-btn`) and Save (`.ds-btn.ds-primary`) at the bottom, Save on the
  right.
- `.ds-scrim` behind it. Escape, the X, and a click on the scrim close it. Same focus rules as Step 3.
- Open on `--ds-dur-slow` with `--ds-motion-ease-out`, close on `--ds-motion-quick` with
  `--ds-motion-ease-in`, sliding on the x axis.
- If the person resizes the window across 768 px while it is open, switch container and keep the content
  and any typed values.

## Step 5. One sheet at a time (Rule 5)

**Replace, don't stack.** If something inside the sheet opens another view (for example "Saved addresses >"
inside "Edit delivery address"):

- Do NOT open a second sheet on top. With two sheets, the person doesn't know which one a swipe will close.
- DO replace the content of the same sheet:
  1. Put the new view in the same sheet, sliding in from the right (`--ds-dur` with `--ds-motion-ease-out`).
  2. Show a back chevron "<" left of the new title ("< Saved addresses"). The close X stays on the right.
  3. The back chevron returns to the previous view (the push run in reverse) and keeps what was typed.
  4. Picking an item in the new view (a saved address) fills the previous view and returns to it.
  5. One swipe down, X, Escape, or scrim closes the whole sheet, from any view. Keep a counter in code:
     "sheets open" must never be more than 1.
- The same rule applies to the desktop drawer: one drawer, content replaced, back chevron.
- If the next step is a real stop (Delete, Discard), a modal over the sheet is fine. A modal is not a sheet.

---

## Worked example

**Input (the request):** "On the order details screen, let people change the delivery address. Phone and web."

**Step 1:** They need to see the order while editing, it is short and reversible. -> Bottom sheet on phone,
drawer on desktop. Deleting a saved address would be a modal.

**Step 1 extras:** typed fields, so a Save button and the "Discard changes?" guard.

**Step 2 plan** (a form using all three heights):
```
peek: "Delivery address" + "Delivery · 18 Mill Road"
half: Full name, Street, City, Postcode, "Saved addresses (8) >", Save address
full: same form, plus room for the keyboard
opens at: half (they tapped "Edit delivery address")
```

**Expected result:**
- Phone: tapping "Edit delivery address" slides a floating sheet (inset 8 px, 28 px corners) up to 50% of the
  screen in 320 ms, after the light scrim; the order items stay visible above it. Tapping Street moves the sheet
  to 92%. Dragging the grabber to about 85% and letting go lands on full (92%); dragging to about 45% lands on
  half (50%).
- From half, a quick flick down (say 1.4 px/ms over 80 px) goes to peek; a second flick from peek closes it.
  A slow drag from half down to about 30% of the screen lands on peek. From peek, a slow drag that pulls it
  below peek by less than half of peek's height springs back; more than half closes it.
- Tapping "Saved addresses >" replaces the sheet content with "< Saved addresses" and the 8 addresses; picking
  "Studio" fills the form and returns to it. Only one sheet is ever open.
- Desktop at 1440 px wide: the same form opens in a right drawer 440 px wide (31% of the window); the orders
  table stays visible with the order row highlighted. Resizing the window to 1000 px wide: the drawer becomes
  400 px, because 440 px would be more than 40% of 1000 px. At 700 px wide it turns into a bottom sheet.
- With typed changes, swiping down asks "Discard changes?" first.

---

## Check before calling it done

Go through every line. Each must be "yes".

- [ ] Step 1 choice is written down with a one-sentence reason. A modal is used only for stops (destructive,
      paid, can't be undone).
- [ ] The sheet rests only at the planned heights (from 15% / 50% / 92%). Drag it to random spots and release
      ten times: it never stays between heights.
- [ ] Each height shows what the plan says. Peek is one line, not half a form.
- [ ] A fast downward flick (a quick swipe that lasts under 150 ms) from the lowest height closes it, even after
      a short move (80 px). From a higher height, a flick goes one height down.
- [ ] From the lowest height, a slow drag 40% of the way down and release: it goes back. 60%: it closes.
- [ ] `node reference/decide-release.js` passes all 10 release checks.
- [ ] Settle uses `--ds-motion-spring-settle` (or `--ds-dur-slow` + `--ds-motion-ease-out`), with 0% overshoot;
      opening is `--ds-dur-slow`, closing `--ds-motion-quick` + `--ds-motion-ease-in`; `transform` and `opacity`
      only.
- [ ] The sheet uses `.ds-sheet.ds-float` with `.ds-grab`; the grabber's hit area is at least `--ds-tap` (44 px)
      tall, and tapping it or pressing Enter on it cycles heights.
- [ ] `grep -nE "[0-9]+(ms|px|vw|vh)|cubic-bezier|rgba?\("` on the app's sheet CSS/JS prints nothing outside your
      design tokens file (and the media-query breakpoint `768px`, since CSS custom properties cannot be used inside
      `@media` conditions).
- [ ] X, Escape, back gesture, and scrim tap close it. With unsaved changes, they ask "Discard changes?" first.
- [ ] Focus moves into the sheet on open, stays inside, and returns to the opener on close.
- [ ] Below full the content does not scroll; at full it scrolls before the sheet moves.
- [ ] At 768 px wide and above it is a right drawer. Measure it at 1000, 1440, and 1920 px wide: width is
      always between 320 px and 40% of the window (except 320 px when 40% is smaller).
- [ ] Drawer has title, a subtitle naming the item, X, stacked fields, Cancel and Save (Save on the right).
      Resizing the window across 768 px while open keeps typed values.
- [ ] On a phone, tapping a text field at half moves the sheet to full. Opening the sheet does not pop up the
      keyboard by itself.
- [ ] Choices apply live (no Save) or typed fields use Save + guard, as decided in Step 1.
- [ ] Destructive actions open a modal from the page, not from a second sheet.
- [ ] Nested steps replace content with a back chevron. "Sheets open" is never 2. One swipe closes everything.
- [ ] With reduced motion on (system setting or the app's own toggle): opacity only, 100 ms, no slides, no
      rubber-band; the same end states.
- [ ] No real names, addresses, keys, or other private data in the sample content.
