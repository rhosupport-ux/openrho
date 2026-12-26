---
name: show-the-thing
description: Put what a business sells, makes or does in one real picture on the first screen, on a phone too. Use for any page that sells something.
license: MIT
triggers: ["sell", "sells", "selling", "buy", "for sale", "shop", "store", "rental", "rent out", "handmade", "i make", "we make", "fixes", "repair", "repairs", "restore", "rescue", "truck", "bakery", "restaurant", "cafe", "barbershop", "salon", "nail tech", "menu", "bookings", "take people", "shows for", "products", "sign company"]
od:
  category: part
  subjects: []
---

# Show the thing

People decide by looking. The first screen shows what is sold, made or done, big enough to want it.

- **Which picture, in order:** 1. The person's own photo, if there is one in the project. 2. One new photo from a picture tool you have (`generate_image`, or a connected one). The request for this page covers that one picture; make no more than one without asking. 3. No picture tool: one large, simple drawing, never a row of small ones.
- **Ask the tool for** the exact thing, close up, in real light, in this page's colours, on a plain ground. Labels blank: made-up lettering comes out as gibberish. For a service, show the tools, hands at work or the result, never a face someone could take for the owner.
- **Keep building while it is made,** with its space held by `aspect-ratio`.
- **On a phone it comes right after the headline,** before the second button, any cards or long text, so it shows without scrolling. On a desktop, beside the words.
- **Framed to fit the style,** never under the words.
- **Be honest:** save it as `product.jpg` and tell the person it is made, a stand-in for their own photo. The `alt` says "Illustration:" and what it shows.
