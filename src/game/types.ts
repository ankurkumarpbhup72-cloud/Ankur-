/**
 * Core types and configuration constants for Apex Highway Racer.
 */

export type GameStatus = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type CarLiveryId = 'crimson' | 'cobalt' | 'emerald';

export interface CarLivery {
  id: CarLiveryId;
  name: string;
  body: string;
  accent: string;
  stripe: string;
}

export const CAR_LIVERIES: CarLivery[] = [
  {
    id: 'crimson',
    name: 'Apex Orange',
    body: '#EA580C',
    accent: '#F97316',
    stripe: '#FFF7ED',
  },
  {
    id: 'cobalt',
    name: 'Cobalt GT',
    body: '#2563EB',
    accent: '#3B82F6',
    stripe: '#EFF6FF',
  },
  {
    id: 'emerald',
    name: 'Track Emerald',
    body: '#059669',
    accent: '#10B981',
    stripe: '#ECFDF5',
  },
];

export interface InputState {
  left: boolean;
  right: boolean;
  accelerate: boolean;
  brake: boolean;
}

export interface GameStats {
  score: number;
  highScore: number;
  speedKmh: number;
  elapsedSeconds: number;
  lives: number;
  maxLives: number;
  coinsCollected: number;
  nitroRatio: number; // 0 to 1 remaining
  isNitroActive: boolean;
  isNewHighScore: boolean;
}

export type ObstacleKind = 'sedan' | 'suv' | 'sports' | 'truck' | 'cone' | 'barrier';

export interface Obstacle {
  id: number;
  kind: ObstacleKind;
  lane: number;
  x: number;
  y: number;
  width: number;
  height: number;
  speed: number; // Forward speed relative to world (0 for static cones/barriers)
  color: string;
  accentColor: string;
  nearMissed: boolean;
  knockedOut: boolean;
  vx: number;
  vy: number;
  rotation: number;
}

export type PickupKind = 'coin' | 'nitro' | 'repair';

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  radius: number;
  pulsePhase: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export const HIGH_SCORE_STORAGE_KEY = 'apex_highway_racer_high_score_v1';
