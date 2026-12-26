---
name: price-list
description: Make a price list, a menu of services or a small food menu to print, hang up or save as a PDF.
license: MIT
triggers: ["price list", "pricelist", "list of prices", "price sheet", "price menu", "rate card", "menu to print", "menu i can print", "service menu", "services menu"]
od:
  category: kind
  subjects: []
---

# Price list

You get one sheet of paper that prints right, fonts, and a check. **The design is yours.**

```sh
cp "<this folder>/price-list.html" .
cp -r "<this folder>/fonts" .
```

Write your styles in the second `<style>` and everything else inside `<main class="sheet">`. The sheet is 816 x 1056 px, so use px. It hangs on a wall or lies on a counter: someone reads it from two steps away.

## How it looks

It must look like that business at first glance. Pick the colours, the letters and a drawing from what they do.

- **A drawing at the top,** in inline SVG: a dog in a bath, a stack of tyres, a cone with two scoops. Simple shapes, friendly, about a quarter of the sheet.
- **A heading that says what it is:** their name if they gave one and "Prices", or "Grooming prices".
- **Every line is a name and its price,** the price large and in the strong colour. Up to 6 lines: 30 px or more, with room between them. Up to 14: 22 px or more. Beyond that, two columns.
- **Fill the sheet.** Few lines means bigger lines, never an empty half.
- **Groups** only when there are enough lines, named as customers say it: "Hands", "Feet".
- **Two fonts at most,** from the ones that come with it: loud `Big Shoulders Display`, `Alfa Slab One`, `Archivo`; friendly `Fredoka One`, `Quicksand`, `Bricolage Grotesque`; elegant `Cormorant Garamond`, `Instrument Serif`; clean `Inter`, `DM Sans`, `Space Grotesk`, `Work Sans`; hand-written `Caveat Brush`.
- Light paper, dark words, so it prints well.

## The words

Nothing made up: no services, prices, times, phone numbers, addresses or offers they did not give, and nothing about what a price includes. A service without a price: `$[ ]`, so they can fill it in by hand. Neither given: put in what such a place usually offers with `$[ ]` for every price, and say that you guessed the names. List what is blank at the end of your reply.

## Check it

Open it in the app's browser and run `checkPaper()` in the page (`evaluate`): it lists what is off the sheet, too small, on top of each other, empty or blank. Fix and run it again. Then look at it once.

## Tell them

It prints on one page, and "Save as PDF" above the page saves it. No such button: the browser's print window does the same.
