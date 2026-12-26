# What your AI asks before it does it

OpenRho asks before commands it recognises as dangerous. It is a seat belt, not a lock: a program can still do harm in
ways it does not see. Keep a copy of what matters.

You choose how freely it works in Settings, What May It Do: "Ask me first", "Ask for big things" or "Just go". One chat
can have its own choice.

## What it asks about

- Deleting folders, wiping disks, and throwing away work git does not have
- Pushing to a branch others use, and overwriting it
- Going into another computer, and changing something there
- Sending mail, posting, and other things in your name
- Spending money
- Reading keys and passwords, also the ones saved in OpenRho's browser ([more](saved-passwords.md))
- Installing for the whole computer, and changing what starts by itself
- Commands that hide what they do

An automation asks the same way, each time it runs. When nobody is there it waits in the chat that made it. A script is
the exception: it asks when it is made, and a step that needs a yes later is refused, because a script cannot wait.

## What it does not see

It reads commands before they run. It does not watch the programs they start. So it can miss:

- What a program does inside: a build, a test or an installer that deletes or sends something
- A harmless-looking script that changes after it was read
- A command put together while it runs, from pieces, a variable or a download
- A tool with an unusual name, or a common tool copied under another name
- A command written in a language it does not read
- A connector whose tool does more than its name and its own description say
- Anything you allowed with "Always" or "Just go"

For work you do not trust, use a separate computer or a virtual machine without your keys and files on it.
