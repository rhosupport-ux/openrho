export type Widget = {type: string; title?: string; items?: {source_url?: string}[]};

export type AnswerPart =
  | {kind: 'text'; text: string}
  | {kind: 'widget'; widget: Widget}
  | {kind: 'invalid' | 'pending'};

export function splitAnswer(answer: string): AnswerPart[];
