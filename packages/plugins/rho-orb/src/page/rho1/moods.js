// Rho's moods. Colours and choreography are read off the 32 approved board orbs
// (rhobear-north-star outputs/rho-ux-flows/img/orbs) and the Firefly states sheet.
// iris: [inner, outer] plasma colours · spark: swimming-light colour · gas: inner vapour tint
// glow: iris brightness 0..1.5 · pace: swim speed multiplier · form: default light formation
// style: iris pattern weights { fibers, rings, bolts, spiral }

const M = (iris, spark, gas, glow, pace, form, style) => ({ iris, spark, gas, glow, pace, form, style });
const FIBERS = { fibers: 1, rings: 0.25, bolts: 0, spiral: 0 };
const RINGS = { fibers: 0.35, rings: 1, bolts: 0, spiral: 0 };
const BOLTS = { fibers: 0.4, rings: 0.1, bolts: 1, spiral: 0 };
const SPIRAL = { fibers: 0.45, rings: 0.15, bolts: 0, spiral: 1 };

export const MOODS = {
  // Firefly canon (rho-orb-live.js): idle = dark glass, active = blue lightning,
  // thinking = violet spiral, speaking = teal rings
  idle:                  M(['#9fe8ff', '#2a6f9e'], '#bdf3ff', '#5aa9c9', 0.35, 0.6, 'swim',     FIBERS),
  active:                M(['#d6f4ff', '#2f7bff'], '#a9dcff', '#3d7dff', 1.0,  1.3, 'swim',     BOLTS),
  thinking:              M(['#f0d9ff', '#7b4dff'], '#d9c2ff', '#6a48d8', 0.95, 1.6, 'spiral',   SPIRAL),
  speaking:              M(['#e6fffb', '#1fc8c0'], '#b9fff4', '#2fb5b0', 1.0,  1.0, 'swim',     RINGS),

  // the 32 board moods
  'agent-deployed':      M(['#e9fff4', '#14d98c'], '#a6ffd6', '#1fbf80', 1.1,  1.2, 'ring',     RINGS),
  apologetic:            M(['#fff1d6', '#d98a1c'], '#ffd59a', '#b0701c', 0.55, 0.5, 'low',      FIBERS),
  broke:                 M(['#ffb4a0', '#7a1408'], '#ff8a70', '#5a1008', 0.35, 0.3, 'low',      BOLTS),
  'build-failed':        M(['#ffd2c0', '#e0240e'], '#ff9a7a', '#a8180a', 1.2,  1.4, 'scatter',  BOLTS),
  building:              M(['#e4f6ff', '#2f8cff'], '#b5ddff', '#2f74d8', 1.0,  1.1, 'stack',    RINGS),
  celebrating:           M(['#fff3fb', '#ff5fc8'], '#ffe28a', '#b44fe0', 1.3,  2.0, 'burst',    SPIRAL),
  coding:                M(['#dcefff', '#2d6bff'], '#9fd0ff', '#2a58d0', 1.0,  1.5, 'swim',     BOLTS),
  compacting:            M(['#f2fbff', '#3a8dff'], '#c4e6ff', '#3070d0', 1.1,  1.0, 'inward',   FIBERS),
  concerned:             M(['#e7dcff', '#5b2fd0'], '#c2a8ff', '#4a2aa8', 0.6,  0.5, 'low',      FIBERS),
  curious:               M(['#f3e4ff', '#9a55ff'], '#e0c8ff', '#7a48e0', 0.9,  1.1, 'question', SPIRAL),
  debugging:             M(['#ffe8cc', '#ff8a1f'], '#9fd0ff', '#d06a1a', 0.95, 1.4, 'scatter',  BOLTS),
  deploying:             M(['#eaf8ff', '#3fa0ff'], '#c8ecff', '#2f80e0', 1.1,  1.6, 'arrowUp',  RINGS),
  embarrassed:           M(['#ffe0ea', '#ff4f7f'], '#ffb3c8', '#c03a64', 0.6,  0.5, 'low',      FIBERS),
  excited:               M(['#eaffff', '#1fd6ff'], '#c8fbff', '#18a8d8', 1.3,  2.0, 'burst',    BOLTS),
  happy:                 M(['#fff6d8', '#f2b81c'], '#9ff3e6', '#2fbfa8', 1.1,  1.1, 'petals',   SPIRAL),
  laughing:              M(['#fff8e0', '#ffb01f'], '#ffe7a0', '#e09018', 1.3,  1.8, 'burst',    FIBERS),
  live:                  M(['#e8fffc', '#22d0c4'], '#b9fff4', '#1fb0a8', 1.05, 1.0, 'ring',     RINGS),
  'memory-recall':       M(['#efe4ff', '#6b4dff'], '#c9b8ff', '#5038c8', 1.0,  0.8, 'nodes',    FIBERS),
  'merged-successfully': M(['#eaffea', '#2fd85a'], '#b8ffc6', '#24b04a', 1.15, 1.2, 'check',    FIBERS),
  'pr-merged':           M(['#e4eaff', '#5a6bff'], '#c9d0ff', '#6a48e0', 1.0,  1.2, 'helix',    SPIRAL),
  'pr-opened':           M(['#e6fbff', '#2fc6ff'], '#c0f2ff', '#22a0d8', 1.0,  1.0, 'petals',   FIBERS),
  'pr-reviewed':         M(['#eaf4ff', '#3a86ff'], '#ffd27a', '#2f70d8', 1.0,  1.0, 'ring',     RINGS),
  proud:                 M(['#fbffe0', '#c8e02f'], '#fff0a0', '#7ac83a', 1.15, 1.0, 'fountain', FIBERS),
  retrying:              M(['#e4f2ff', '#2f7bff'], '#b0d8ff', '#2a62d0', 0.95, 1.6, 'circle',   SPIRAL),
  sleepy:                M(['#9fc8ff', '#1a3a7a'], '#7fa8e0', '#1a2f60', 0.18, 0.25, 'swim',    FIBERS),
  snicker:               M(['#fff0d0', '#e8961f'], '#ffd08a', '#b87018', 0.8,  1.0, 'spiral',   SPIRAL),
  surprised:             M(['#ffffff', '#5ad8ff'], '#e8fbff', '#40b8e8', 1.4,  1.2, 'ring',     RINGS),
  testing:               M(['#e8f2ff', '#3a7bff'], '#c8deff', '#2f62d0', 1.0,  1.2, 'atom',     RINGS),
  'tool-calling':        M(['#fff4dc', '#ffaa2f'], '#ffd88a', '#3a6ad0', 1.0,  1.2, 'nodes',    FIBERS),
  'waiting-on-you':      M(['#e8f6ff', '#2f8cff'], '#bfe4ff', '#2a70d8', 0.85, 0.6, 'ring',     RINGS),
  working:               M(['#e4f2ff', '#2f7bff'], '#b8dcff', '#2a62d0', 1.0,  1.3, 'circle',   RINGS),

  // brief §2B moods the board doesn't have
  discovery:             M(['#eafff0', '#18d870'], '#b4ffd0', '#1aa858', 1.3,  1.4, 'burst',    FIBERS),
  confused:              M(['#efe6ff', '#9a7ad8'], '#d8c8ff', '#7a62b8', 0.7,  0.7, 'question', { fibers: 0.7, rings: 0.1, bolts: 0.35, spiral: 0.4 }),
  angry:                 M(['#ffd0c4', '#ff2a10'], '#ff8a6a', '#b81808', 1.35, 1.1, 'ring',     { fibers: 0.8, rings: 0.3, bolts: 0.8, spiral: 0 }),
  // Always know who is talking. Another agent on Rho's voice tints her in that agent's colour.
  'agent-claude':        M(['#ffe6d8', '#d97757'], '#ffc9a8', '#b85a3a', 1.15, 1.0, 'ring',     RINGS),
  'agent-codex':         M(['#e2fff2', '#10a37f'], '#a8f5d8', '#0c8064', 1.1,  1.0, 'ring',     RINGS),
  'agent-link':          M(['#eaffdc', '#4cbf3a'], '#c6ffa8', '#3a9a2c', 1.1,  1.0, 'ring',     RINGS),
  'agent-kimi':          M(['#fbe4ff', '#c04fe0'], '#f0c4ff', '#9a3ab8', 1.1,  1.0, 'ring',     RINGS),
  'agent-jarvis':        M(['#fff6d4', '#e8b828'], '#ffe89a', '#b88e18', 1.1,  1.0, 'ring',     RINGS),
  'agent-other':         M(['#f4f6fa', '#9aa6b8'], '#e4e8f0', '#78849a', 1.0,  1.0, 'ring',     RINGS),
};

// heat: how lit the eye is, 0 dim and timid .. 1 blazing (angry is the Eye-of-Sauron end).
// (Levitation is not emotional: Rho floats the same way in every mood.)
const HEAT = {
  idle: 0.35, active: 0.7, thinking: 0.6, speaking: 0.65,
  'agent-deployed': 0.7, apologetic: 0.2, broke: 0.08, 'build-failed': 0.95,
  building: 0.6, celebrating: 0.85, coding: 0.6, compacting: 0.5,
  concerned: 0.2, curious: 0.5, debugging: 0.65, deploying: 0.7,
  embarrassed: 0.2, excited: 0.85, happy: 0.7, laughing: 0.8,
  live: 0.65, 'memory-recall': 0.55, 'merged-successfully': 0.75, 'pr-merged': 0.65,
  'pr-opened': 0.55, 'pr-reviewed': 0.55, proud: 0.75, retrying: 0.5,
  sleepy: 0.03, snicker: 0.55, surprised: 0.8, testing: 0.55,
  'tool-calling': 0.55, 'waiting-on-you': 0.4, working: 0.6,
  discovery: 0.8, confused: 0.3, angry: 1.0,
  'agent-claude': 0.7, 'agent-codex': 0.7, 'agent-link': 0.7, 'agent-kimi': 0.7, 'agent-jarvis': 0.7, 'agent-other': 0.6,
};
for (const [name, m] of Object.entries(MOODS)) m.heat = HEAT[name] ?? 0.55;

// legacy voice states (rho-orb-live.js STATE_ALIAS) resolve to the Firefly four
export const STATE_ALIAS = { listening: 'active', hearing: 'active', loading: 'thinking', error: 'thinking' };

export function resolveMood(name) {
  return MOODS[STATE_ALIAS[name] || name] || MOODS.idle;
}
