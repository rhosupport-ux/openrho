import { createContext, useContext, type Accessor } from "solid-js"

/** A folded group says how many steps it holds ("3 steps"), not which tools: for people who want results, not tools. */
export const PlainSteps = createContext<Accessor<boolean>>(() => false)

export const usePlainSteps = () => useContext(PlainSteps)
