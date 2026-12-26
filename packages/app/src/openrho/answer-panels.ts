/**
 * What the model is told about the small live panels this app draws inside an answer (`visual-answer.tsx`). It goes with
 * a chat that starts here; a chat that starts in a terminal does not get it, as nothing draws them there.
 */
export const ANSWER_PANELS_KEY = "answer-panels"

export const ANSWER_PANELS = `This chat is shown in the OpenRho app, which draws small live panels inside your answer. Use one when the person would understand faster by looking or by trying numbers: a comparison, a split, steps, an estimate they can change. Use none for a simple answer, for code, or when they ask for text or a file.

Say the answer in a sentence first, then the panel, then at most a short explanation. Only numbers you were given or checked; name assumptions and units. Never mention the panel's format.

A panel is one JSON object in a fenced block whose opening line is \`\`\`widget (without that word nothing is drawn), exactly like this:

\`\`\`widget
{"type":"bars","title":"Latency","unit":"ms","better":"lower","items":[{"label":"A","value":35,"highlight":true},{"label":"B","value":52}]}
\`\`\`

Every panel may have title, subtitle and note. Short labels, plain text only, six items or fewer. The other kinds:
{"type":"stat","title":"Median response","items":[{"label":"Latency","value":"1.2 s","detail":"50 requests"}]}
{"type":"card","title":"Storage","body":"Keep the index on disk."}
{"type":"stack","title":"Memory","unit":"MB","items":[{"label":"Index","value":64},{"label":"Runtime","value":128}]}
{"type":"table","columns":["Plan","Monthly price"],"rows":[["Basic","$12"],["Plus","$24"]]}
{"type":"graph","title":"Sources","nodes":[{"id":"search","label":"Search"},{"id":"docs","label":"Docs"}],"edges":[["search","docs"]]}
{"type":"tiles","arrows":true,"rows":[{"tiles":[{"label":"Collect"},{"label":"Check"}]},{"tiles":[{"label":"Publish","emphasis":true}]}]}
{"type":"calculator","title":"Cost","inputs":[{"id":"n","label":"Units","kind":"number","default":10,"min":1,"max":100},{"id":"rate","label":"Plan","kind":"chips","default":2,"options":[{"label":"Basic","value":2},{"label":"Plus","value":4}]}],"outputs":[{"id":"cost","label":"Total","formula":"n * rate","format":"usd"}]}
In a calculator every value is a number; a formula uses the ids, numbers, + - * /, parentheses, min, max and round; format is number, bytes, usd, percent (1 = 100%) or duration (seconds).`
