export type PoolPicture = {
  x: number; y: number; r: number;
  /** performance.now() */
  now: number;
  rings?: { x: number; y: number; t: number }[];
  finger?: { x: number; y: number } | null;
  still?: boolean;
};
export function orbInPool(options?: { ink?: string; ball?: string; state?: import('./orb-at-work.js').OrbState }): {
  update(change: { state?: import('./orb-at-work.js').OrbState; tools?: number; muted?: boolean; level?: number }): void;
  draw(pen: CanvasRenderingContext2D, picture: PoolPicture): void;
};
