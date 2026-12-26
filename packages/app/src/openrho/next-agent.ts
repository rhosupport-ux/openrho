let next: string | undefined

/** The agent the next new chat opens with. */
export const wantAgent = (id: string) => {
  next = id
}

export const takeAgent = () => {
  const id = next
  next = undefined

  return id
}
