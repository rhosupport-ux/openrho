---
name: order-a-server
description: Use when the person wants work to go on while their computer is off, needs a server or more memory, or asks about the RHOBEAR server they have.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["need a server", "want a server", "get a server", "get me a server", "order a server", "rent a server", "buy a server", "bigger server", "my rhobear server", "while my computer is off", "when my computer is off", "when my laptop is closed", "while my laptop is closed", "keep running overnight", "run all night", "runs all night", "always on computer"]
od:
  category: job
---

# A server for the person

A RHOBEAR server is a whole computer of their own with OpenRho on it, always on. It costs money every month.

1. Ask what should run there and whether it has to run when this computer is off. For one long job tonight, leaving
   this computer on is free. Say that.
2. Choose the smallest that fits, and say in one sentence why: how much memory the work needs, and how you know.
   Measure it here if you can, instead of guessing.
3. In OpenRho, every server that can be had now, with its price, stands in **Marketplace > Servers**, and so do the ones
   they already rent. Send them there with what to look for: "4 GB is enough, the cheapest one in Europe".
4. If they have it on a server already, look before you order another.

## With the RHOBEAR connector's server tools

- `servers.list` shows what they have, `servers.status` an order that is still open. Both are free.
- Say the price, that it repeats every month, and that AI use is not in it. The price comes from the tool, never from
  memory.
- Only after a clear yes: `servers.order`. It charges nothing. It gives a link, and the person pays there themselves.
  Never fill in a card for them.
- "Waiting for a machine" means it is paid and they get a mail when it is up. "Refunded" means it could not be delivered
  and the money goes back. Say it just like that. Ask again after a few minutes, not every few seconds.
- If the answer says to do this at the computer, tell them exactly that and name no price.

## After that

- When it is ready, say what would move over and what stays here. Move nothing without a yes.
- Before a server is ended, ask what on it has to be kept, and bring that to a safe place first.
