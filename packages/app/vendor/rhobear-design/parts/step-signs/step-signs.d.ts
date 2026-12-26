export type Step =
  | 'read' | 'write' | 'edit' | 'find' | 'search' | 'web' | 'note' | 'run' | 'ask' | 'skill' | 'open' | 'tell' | 'recall'
  | 'use' | 'may' | 'prepare' | 'script' | 'draw' | 'change' | 'look' | 'readText' | 'writeDown' | 'speak' | 'model'
  | 'servers' | 'knowledge' | 'forYou' | 'todo' | 'askYou' | 'secret' | 'film' | 'useFrom'
  | 'ssh' | 'test' | 'git' | 'install' | 'build' | 'think';
export type StepOptions = {
  /** A step this part does not know draws nothing: a guess is worse than no sign. */
  step?: Step | (string & {});
  /** It moves only while the step runs. */
  running?: boolean;
  /** In pixels of the page. Up to 19 a simpler drawing is used. */
  size?: number;
  still?: boolean;
  reduced?: boolean;
};
export const steps: Record<Step, string>;
export const signs: string[];
/** The words beside it carry the meaning; the sign is hidden from a screen reader. */
export function mount(el: Element, options?: StepOptions): { update(options: StepOptions): void; play(): void; destroy(): void };
