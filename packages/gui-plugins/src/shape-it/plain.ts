/**
 * Laid over the pinned editor's own look. Only the room behind the work has color: its panels are the app's, white
 * by day and near black by night, and its words are untinted. The person's own part colors stay as they are.
 */
export const plain = `
.room { --soft: #55555a; --on-hover: #38383c; --glass: rgb(255 255 255 / .99) }
.room[data-theme='dark'] { --k: 245 245 247; --on: #0b0b0f; --soft: #b4b4b9; --glass: rgb(20 20 24 / .99) }
`
