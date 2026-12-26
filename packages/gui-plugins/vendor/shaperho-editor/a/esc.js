// A name comes from outside: it is text, never markup. Everything that writes one into the page goes through here.
export const esc = (t) => String(t).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
