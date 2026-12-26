# Passwords saved in the browser

OpenRho can keep the passwords you type in its browser and fill them in again. It asks before it saves one.

## What your agent gets

Your agent is never shown a saved password. It can ask to sign in to a site; you answer, and OpenRho signs in in a
window of its own. A password saved for a program on this computer (localhost, over http or https) is never used for your agent. When the agent goes
on in a tab a password was used in, OpenRho opens the page anew, keeps no record of what the sign-in sent, and takes
the password out of what the agent reads.

A picture of a page is not taken while a password you used may be in it. OpenRho reads the page as it is drawn: its
text, its fields, what stands beside a node, and what a closed part of the page shows. A page that draws on a canvas is
never photographed, because no such reading can see what a drawing holds.

## Where they are kept

In a file on this computer, locked with the safe of your system: Keychain on a Mac, your keyring on Linux, your account
on Windows. They are not sent to us. On Linux without a keyring nothing is saved.

## What this does not do

- Programs that run under your account on this computer could open the file on Windows, as with other browsers. OpenRho
  asks before a command it recognises that reads the file or opens the lock. That is a hint, not a wall.
- A site can keep a password you type there, also in a service worker, and show it later in pieces. An agent that ran a
  script on a site before could have left such a worker. The window OpenRho signs in with does not use them; your own
  tabs do.
- A password that was used stays in the app's memory until you close OpenRho, so that it can be taken out of what the
  agent reads. Programs that run under your account could read it there.
- A password a page's own script or another extension puts into a field is not saved and not taken out elsewhere. The tab
  it was used in is still opened anew before the agent works there.
- A password shorter than 6 characters is not saved. One you type yourself is not taken out of what a page shows.
- A saved password of digits alone, shorter than 8 digits, is kept but not taken out of what a page shows: it would
  strike out every order number of the same digits.
- A changed password is offered to replace the saved one only once the page shows the account open. Where a page does not
  say so, it is offered at your next sign-in with it.
- Whether a site let you in is read from its page: the password was sent, or the page shows a way to sign out that you
  can see. Once it shows the account open the window ends, also when you finished a step in it yourself rather than
  OpenRho filling it. A page that only greets you, or shows no sign-in at all, is given half a minute for its form; then
  it counts as signed in only if the password was sent.
- A picture of a page is refused while a password you used may be in it, but OpenRho cannot read what an image or a video
  shows: a page that draws the password into a picture file, or into the background of an element, is photographed as it
  is.
- What you copy may stay in the clipboard history of your system.
