/** Four plain signs of one family: hears you, thinks, speaks, takes turns. Our own drawing. */
const LIPS =
  '<path d="M1.8 12.3C3.6 9.5 5.2 8 6.5 8c.8 0 1.1.5 1.7.5S9.1 8 9.9 8c1.3 0 2.9 1.5 4.7 4.3-1.9 2.8-3.9 4.2-6.4 4.2s-4.5-1.4-6.4-4.2z"/><path d="M4.7 12.2c2.3.8 4.7.8 7 0"/>'

const HALF =
  '<path d="M12 5.3C11 3.5 8.7 3.1 7.3 4.5 5.3 4.3 3.9 6 4.4 7.8 2.7 8.7 2.3 11 3.6 12.4 2.7 14.3 3.7 16.5 5.7 16.9 6.2 19.4 9 20.4 10.8 19.2 11.6 18.6 12 17.7 12 16.8"/><path d="M7.3 8.9c1.3-.3 2.3.3 2.7 1.4M6.7 13.5c1-.9 2.5-.8 3.3.3"/>'

const SIGNS = {
  thinks: `${HALF}<g transform="matrix(-1 0 0 1 24 0)">${HALF}</g><path d="M12 5.3v11.5"/>`,
  hears:
    '<path d="M8.7 9.4a5.7 5.7 0 0 1 11.4 0c0 3.3-2.8 4.1-3.7 6.2-.6 1.5-.9 4-3.4 4a3.2 3.2 0 0 1-3.2-3"/><path d="M11.7 9.6a2.7 2.7 0 0 1 5.4 0c0 1.7-1.7 2-2.1 3.5"/><path d="M5.9 6.7a7 7 0 0 0 0 5.6"/><path d="M3 5a11 11 0 0 0 0 9"/>',
  speaks: `${LIPS}<path d="M17.4 9.3a4.6 4.6 0 0 1 0 6"/><path d="M20.3 6.8a8.8 8.8 0 0 1 0 11"/>`,
  turns: `${LIPS}<path d="M18.3 5v14.6" stroke-width="2.4"/><path d="M21.6 9.3a7 7 0 0 1 0 6" opacity=".45"/>`,
} as const

export type SignName = keyof typeof SIGNS

export function Sign(props: { name: SignName; size?: number }) {
  return (
    <svg
      class="or-sign"
      viewBox="0 0 24 24"
      width={props.size ?? 24}
      height={props.size ?? 24}
      aria-hidden="true"
      // eslint-disable-next-line solid/no-innerhtml -- our own constant markup
      innerHTML={SIGNS[props.name]}
    />
  )
}
