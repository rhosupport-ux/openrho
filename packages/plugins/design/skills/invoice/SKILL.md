---
name: invoice
description: Make an invoice, a bill, a receipt or a quote for work, ready to print or save as a PDF. It adds up the lines by itself.
license: MIT
triggers: ["invoice", "receipt", "quote for a customer", "estimate for a customer", "bill for", "bill a client", "bill my client", "estimate for"]
od:
  category: kind
  subjects: []
---

# Invoice

```sh
cp "<this folder>/invoice.html" .
```

Open the copy and change only the words, the rows and `data-` values. **Never write a total:** the page adds up every row, the tax and the sum by itself, so they are always right.

- **A row:** `<tr data-qty="3" data-price="80"><td>Fixing the kitchen tap</td></tr>`. Plain numbers, no currency sign. For a fixed price use `data-qty="1"`.
- **Currency:** `data-currency="USD"` on `<main>` (`EUR`, `GBP`, `MXN`...). Use the one their country has; ask only if you cannot tell.
- **Tax:** `data-tax="8.5"` on `<main>`. Leave it at `0` unless they gave a rate: never guess one, and say you left it out.
- **A quote or an estimate:** say so in `<h1>` and `<title>`, "Valid until" in place of "Pay by", take `hidden` off `<section class="sign">` so both can sign, and delete "Thank you". Say what the price covers only if they told you.
- **A receipt:** the word in `<h1>` and `<title>`, "Paid on" in place of "Pay by", and how it was paid.
- **Their colour:** `--accent` at the top. One colour, dark enough to read on white.

Nothing made up: no names, addresses, account numbers, tax numbers, prices or dates they did not give, and nothing about what the work or a price includes. Keep the blank, like `[your address]`, and list the blanks at the end of your reply. Today's date and number 1 are fine for a first invoice; say so.

Open it in the app's browser and run `checkPaper()` in the page (`evaluate`): it lists blanks and anything that does not fit. Then look at it once. Tell them the total, what is still blank, and that "Save as PDF" above the page saves it. No such button: the browser's print window does the same.
