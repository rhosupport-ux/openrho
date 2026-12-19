---
name: design-rules
description: The build rules every screen is held to, and one command that checks a page against them at phone and desktop width. Points to the rule skills (ui-states, ux-laws, ui-motion, typography, oklch-colour, depth-light, corners-spacing, honest-commerce) and the saas-flows recipes. Load before you build or review any page, app screen, form, pricing page, checkout or settings screen, and before you say a page is done.
---

# Design rules

A page is done when it looks designed on a phone and on a desktop, every state is drawn, and nothing in it tricks
the person using it. These skills hold the rules; load the ones your page touches before you write it.

| Skill | Load it when you |
|---|---|
| `ui-states` | build any screen: empty, loading, error, offline, slow, no results, permission, session, validation, success |
| `ux-laws` | lay out a screen, a form, a menu, a pricing table; choose how many options and which one leads |
| `ui-motion` | animate a control, open a panel or sheet, pick a duration or spring |
| `typography` | pick sizes, weights, tracking and line height; set a hero or a big number; put an icon beside text |
| `oklch-colour` | choose a palette, a button colour, hover and disabled states, night mode, a gradient |
| `depth-light` | add a shadow, glass, a dialog backdrop, a border; make night surfaces |
| `corners-spacing` | nest rounded boxes, pick paddings and gaps, centre an icon, size tap targets |
| `honest-commerce` | build pricing, checkout, trials, subscriptions, cancel, upsells or permission prompts |
| `saas-flows` | build sign-up, settings, pricing, checkout or cancel for a product |
| `background-design` | give a hero a living background (its own QA: `qa.mjs`) |
| `frontend-design` | choose an aesthetic direction and avoid the generic generated look |

## Check the page

```bash
node .opencode/skills/design-rules/run.mjs index.html                  # every checker, 390 and 1440 px
node .opencode/skills/design-rules/run.mjs index.html --only ux,commerce
node .opencode/skills/design-rules/run.mjs http://localhost:3000/pricing --widths 390
```

It opens the page in Chromium (Playwright, found the same way as `background-design/qa.mjs`) and runs `ux_check.js`,
`type_check.js`, `depth_check.js`, `concentric_check.js`, `commerce_check.js` and `motion_check.js` from the skills
above. Each finding is a prompt to look: fix it, or say in your reply why it is right for this page. `ui-states` has
its own harness (`ui-states/states_harness.mjs`) because it needs the page's API to fail on purpose, and
`oklch-colour/oklch_check.py` checks colour pairs and ramps from the command line.

Then look at the page yourself at 390 and 1440 px. The checkers find faults; only looking finds a page that is
plain, crowded or off-brand.
