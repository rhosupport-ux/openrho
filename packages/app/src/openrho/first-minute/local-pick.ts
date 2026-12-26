type Row = { fit?: "well" | "tight" | "no"; locked: boolean; tools: boolean }

/** What the first run offers to fetch: models that run well here, take tools and may be fetched by anybody. */
export async function pickLocal<T extends Row>(search: (input: { query?: string }) => Promise<readonly T[]>) {
  return (await search({})).filter((row) => row.fit === "well" && !row.locked && row.tools).slice(0, 3)
}
