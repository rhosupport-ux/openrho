// Rho's animation vocabulary (brief §4). Each behaviour is a short choreography across the
// three systems: steps fire at their time offset and may set the mood (iris), the intent or
// formation (lights), a gesture (body), the voice phase or a pointing direction. When a
// behaviour ends, the layers it took over go back to what they were, unless someone set them
// explicitly while it played (explicit commands outrank behaviours).
//   step: { at: seconds, mood?, intent?, gesture?, voice?, point?: {x,y}|null, energy? }

const B = (category, duration, ...steps) => ({ category, duration, steps });
const S = (at, cue) => ({ at, ...cue });

export const BEHAVIORS = {
  // foundational
  idle:              B('foundational', 0.1, S(0, { mood: 'idle', intent: 'none' })),
  awakening:         B('foundational', 2.4, S(0, { mood: 'sleepy' }), S(0.6, { mood: 'idle', gesture: 'stretch' }), S(1.3, { gesture: 'bounce', intent: 'ring' }), S(2.2, { intent: 'none' })),
  dormant:           B('foundational', 1.5, S(0, { mood: 'sleepy', gesture: 'settle' })),
  settling:          B('foundational', 1.6, S(0, { gesture: 'settle', intent: 'none' })),
  hearing:           B('foundational', 2.0, S(0, { voice: 'listening', gesture: 'tilt' })),
  waiting:           B('foundational', 3.0, S(0, { mood: 'waiting-on-you', intent: 'ring' })),
  drifting:          B('foundational', 3.0, S(0, { gesture: 'lean_left' }), S(1.5, { gesture: 'lean_right' })),

  // working
  searching:         B('working', 3.5, S(0, { intent: 'searching' })),
  scanning:          B('working', 3.0, S(0, { intent: 'searching', gesture: 'lean_left' }), S(1.5, { gesture: 'lean_right' })),
  discovering:       B('working', 2.6, S(0, { intent: 'searching' }), S(1.2, { mood: 'discovery', intent: 'burst', gesture: 'startle' })),
  processing:        B('working', 3.0, S(0, { voice: 'thinking', intent: 'circle' })),
  tool_execution:    B('working', 3.0, S(0, { mood: 'tool-calling', intent: 'nodes' })),
  progress:          B('working', 3.0, S(0, { mood: 'working', intent: 'circle' })),
  calculating:       B('working', 3.0, S(0, { mood: 'testing', intent: 'atom' })),
  sorting:           B('working', 3.0, S(0, { mood: 'building', intent: 'stack' })),
  merging:           B('working', 3.0, S(0, { mood: 'pr-merged', intent: 'helix' })),
  handing_off:       B('working', 2.6, S(0, { point: { x: 1, y: 0 }, gesture: 'lean_right' }), S(1.8, { point: null, intent: 'swim' })),
  receiving_results: B('working', 2.4, S(0, { mood: 'compacting', intent: 'inward' }), S(1.6, { gesture: 'nod' })),
  presenting:        B('working', 3.0, S(0, { mood: 'pr-opened', intent: 'petals', gesture: 'nod' })),
  confirming:        B('working', 2.4, S(0, { mood: 'merged-successfully', intent: 'check', gesture: 'nod' })),

  // expressive
  happy:             B('expressive', 2.5, S(0, { mood: 'happy', gesture: 'bounce' })),
  playful:           B('expressive', 2.8, S(0, { mood: 'snicker', intent: 'petals', gesture: 'playful_bounce' })),
  mischievous:       B('expressive', 2.5, S(0, { mood: 'snicker', intent: 'spiral', gesture: 'tilt' })),
  curious:           B('expressive', 2.5, S(0, { mood: 'curious', intent: 'question', gesture: 'tilt' })),
  excited:           B('expressive', 2.5, S(0, { mood: 'excited', intent: 'burst', gesture: 'playful_bounce' })),
  proud:             B('expressive', 2.8, S(0, { mood: 'proud', intent: 'fountain', gesture: 'stretch' })),
  confused:          B('expressive', 2.8, S(0, { mood: 'confused', intent: 'question', gesture: 'shake' })),
  surprised:         B('expressive', 2.0, S(0, { mood: 'surprised', intent: 'ring', gesture: 'startle' })),
  concerned:         B('expressive', 2.8, S(0, { mood: 'concerned', intent: 'low', gesture: 'settle' })),
  disappointed:      B('expressive', 2.8, S(0, { mood: 'apologetic', intent: 'low', gesture: 'settle' })),
  frustrated:        B('expressive', 2.6, S(0, { mood: 'debugging', intent: 'scatter', gesture: 'shake' })),
  angry:             B('expressive', 2.6, S(0, { mood: 'angry', intent: 'ring', gesture: 'startle' })),
  relieved:          B('expressive', 2.6, S(0, { mood: 'live', gesture: 'settle' })),
  apologetic:        B('expressive', 2.6, S(0, { mood: 'apologetic', intent: 'low', gesture: 'nod' })),
  celebrating:       B('expressive', 3.0, S(0, { mood: 'celebrating', intent: 'burst', gesture: 'playful_bounce' }), S(1.4, { gesture: 'bounce' })),

  // communication
  agreeing:          B('communication', 1.8, S(0, { intent: 'check', gesture: 'nod' })),
  disagreeing:       B('communication', 1.8, S(0, { gesture: 'shake' })),
  pointing_left:     B('communication', 2.2, S(0, { point: { x: -1, y: 0 } }), S(2.0, { point: null })),
  pointing_right:    B('communication', 2.2, S(0, { point: { x: 1, y: 0 } }), S(2.0, { point: null })),
  pointing_up:       B('communication', 2.2, S(0, { point: { x: 0, y: 1 } }), S(2.0, { point: null })),
  inviting_attention:B('communication', 2.0, S(0, { intent: 'ring', gesture: 'bounce' })),
  emphasizing:       B('communication', 1.6, S(0, { voice: 'speaking', energy: 0.9, gesture: 'nod' }), S(1.2, { energy: 0.3 })),
  questioning:       B('communication', 2.2, S(0, { intent: 'question', gesture: 'tilt' })),
  pausing:           B('communication', 1.6, S(0, { energy: 0, intent: 'swim', gesture: 'settle' })),
  interrupting:      B('communication', 1.2, S(0, { gesture: 'startle', intent: 'ring' })),
  acknowledging:     B('communication', 1.4, S(0, { gesture: 'nod' })),
  changing_topic:    B('communication', 2.0, S(0, { intent: 'spiral' }), S(1.3, { intent: 'swim' })),

  // physical
  small_bounce:      B('physical', 1.6, S(0, { gesture: 'bounce' })),
  sideways_lean:     B('physical', 1.8, S(0, { gesture: 'lean_right' })),
  curious_tilt:      B('physical', 1.6, S(0, { gesture: 'tilt' })),
  accelerating:      B('physical', 1.8, S(0, { gesture: 'accelerate' })),
  decelerating:      B('physical', 1.8, S(0, { gesture: 'decelerate' })),
  stretching:        B('physical', 1.6, S(0, { gesture: 'stretch' })),
  viscous_recovery:  B('physical', 2.0, S(0, { gesture: 'startle' })),
  plasma_lag:        B('physical', 1.8, S(0, { gesture: 'accelerate' }), S(0.5, { gesture: 'decelerate' })),
  equilibrium:       B('physical', 1.5, S(0, { gesture: 'settle', intent: 'none' })),
};

export const BEHAVIOR_NAMES = Object.keys(BEHAVIORS);
