---
name: slides
description: Make slides, a presentation, a pitch or a slide deck as one page that is shown with the arrow keys and saved as a PDF. Use for anything someone will show or send slide by slide.
license: MIT
triggers: ["slides", "slide deck", "slideshow", "presentation", "powerpoint", "power point", "ppt", "pitch deck", "keynote", "google slides"]
od:
  category: kind
  subjects: []
---

# Slides

You get the frame: keys to move on, one fixed page per slide, one PDF page per slide, fonts, and a check. **The design is yours.**

```sh
cp "<this folder>/slides.html" .
cp -r "<this folder>/deck" .
```

Write your styles in the `<style>` of `slides.html` and each slide as `<section class="slide">` inside `<main>`. Never edit `deck/`. A slide is always 1280 x 720 px, so use px and place things exactly. The keys, the scaling and the printing are done: add no buttons, no counter script, no scaling.

## 1. What they need it for

Before anything else, write down who will watch and what they must believe or do at the end. Then the slides that takes, 6 to 10 unless they said how many. Leave out what does not help.

- **Money from a bank or an investor:** what you sell, how it went so far, how much you want and what each part of it buys, how it is paid back, what could go wrong and what then, the ask.
- **A talk for school:** the surprising thing first, how it works in steps with a drawing, real examples, a question for the class, one thing to remember.
- **A party, an anniversary, a goodbye:** their story in order, a place for a photo on most slides, few words, a last slide to raise a glass to.
- **Results or a plan at work:** the answer first, the numbers behind it, what changed, what you need decided.
- **Selling something:** the problem in the customer's words, what you do about it, proof you were given, the price, the next step.

## 2. How it looks

It must look like its subject at first glance, with the words covered up. Volcanoes are dark rock and glowing orange; a bakery is warm paper and crust. Pick the colours, the letters and one drawing idea from the subject itself, then keep to them on every slide.

- **Draw the subject** in inline SVG, large, on the cover and wherever it explains something: the mountain cut open, the truck, the tap. Simple shapes, few colours. No drawing for its own sake.
- **Two fonts at most,** from the ones that come with it: loud `Big Shoulders Display`, `Alfa Slab One`, `Archivo`; friendly `Fredoka One`, `Quicksand`, `Bricolage Grotesque`; elegant `Cormorant Garamond`, `Instrument Serif`, `Source Serif 4`; clean `Inter`, `DM Sans`, `Space Grotesk`, `Work Sans`; hand-written `Caveat Brush`; like a machine `JetBrains Mono`.
- **Big enough for the back row:** titles 56 px or more, everything else 24 px or more. If it does not fit, use fewer words.
- **Fill the slide.** One idea each, and let it take the room: a number can be 300 px tall. Change the layout from slide to slide.
- Keep words 56 px from the edges and off the busy part of a picture.

## 3. The words

- A headline says the point, not the topic: "A second oven doubles our mornings", not "Overview".
- Short words, as they would say them out loud. The person talks; the slide only helps.
- **Nothing made up about them:** no names, numbers, dates, places, children, quotes, customers, plans or promises they did not give. That goes for small things too: how old or worn something is, why it is needed, what a price covers, how often or how early they did it. No "every", "always" or "never" about them, also not as a nice phrase. A list of ways, steps or reasons is a claim as well: the guess goes inside the blank, `[first way to pay: cash, card?]`. Leave a blank that asks, `[when did you open?]`, and list those at the end of your reply.
- **Things anyone can look up** are fine when you are sure of them. "The only", "the first", "the most" and who said what: only when you are certain, else say it without.
- **A photo they have to add** is a frame with words that say which one: `[photo: the two of you dancing]`.

## 4. Check it

Open `slides.html` in the app's browser and run `checkSlides()` in the page (`evaluate`). It lists words that are cut off, on top of each other, behind a drawing, over the edge of a box, against the edge of the slide or too small, and blanks. Fix and run it again until only the blanks they must fill are left. Then look at each slide once: `#2` in the address is the second. No browser: go through every slide and add up the heights.

Then read every sentence once more. Is it about them, and did they not say it? Make it a blank or take it out, however likely it is.

## 5. Tell them

One or two sentences: it moves with the arrow keys or a click, and "Save as PDF" above the page saves it, one slide a page. No such button: the browser's print window does the same. Then what they still have to fill in. If they asked for PowerPoint, say plainly that this is a page and a PDF, not a .pptx file.
