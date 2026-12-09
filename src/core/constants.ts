export const GRAVITY = 9.81;

// Van interior dimensions (meters), rear door bottom center at (0, VAN_FLOOR_Y, 0)
export const VAN_FLOOR_Y = 0.55;
export const VAN_WIDTH = 1.36;
export const VAN_HEIGHT = 1.24;
export const VAN_DEPTH = 1.9;
export const VAN_ROOF_Y = VAN_FLOOR_Y + VAN_HEIGHT; // 1.79m
export const VAN_HALF_W = VAN_WIDTH / 2; // 0.68m

// Wheel arch dimensions (left & right protrusions)
export const ARCH_WIDTH = 0.22;
export const ARCH_HEIGHT = 0.28;
export const ARCH_LENGTH = 0.75;
export const ARCH_CENTER_Z = -0.82; // mid-rear of cargo bay

// Net volume & 80% sweet-spot target
export const VAN_NET_VOLUME =
  VAN_WIDTH * VAN_HEIGHT * VAN_DEPTH - 2 * (ARCH_WIDTH * ARCH_HEIGHT * ARCH_LENGTH); // ~3.112 m^3
export const TARGET_CARGO_VOLUME = VAN_NET_VOLUME * 0.8; // ~2.490 m^3

// Ground pickup area bounds (3-sided invisible wall enclosing the fan sorting zones)
export const PICKUP_BOUND_X = 3.05;
export const PICKUP_BOUND_Z_MAX = 2.75;

// Camera turn limits: ±74° to inspect left/right fan wings, ±30° lean when facing van
export const MAX_TURN_DEG = 74;
export const MAX_TURN_RAD = (MAX_TURN_DEG * Math.PI) / 180;
export const MAX_LEAN_DEG = 30;
export const MAX_LEAN_RAD = (MAX_LEAN_DEG * Math.PI) / 180;

// Damage & scoring
export const KICK_WINDOW_SEC = 0.35;
export const SPAWN_GRACE_SEC = 1.2;
export const NORMAL_HIT_VEL_MIN = 3.6;
export const FRAGILE_HIT_VEL_MIN = 2.4;

export const SCORE_BASE_PER_BOX = 100;
export const PENALTY_BROKEN_NORMAL = 150;
export const PENALTY_BROKEN_FRAGILE = 300;
export const PENALTY_REMAINING = 100;

export type ParcelCategory = 'small' | 'standard' | 'flat' | 'heavy' | 'fragile';

export type ParcelZone = 'ground' | 'inside' | 'doorway';

export type DamageState = 'intact' | 'creased' | 'broken';

export type GameState = 'playing' | 'kicking' | 'closing' | 'settled';
