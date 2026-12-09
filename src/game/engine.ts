/**
 * Apex Highway Racer — 60 FPS HTML5 Canvas Game Engine
 * Handles delta-time physics, procedural 4-lane highway rendering,
 * fair obstacle/traffic spawning, collision detection, particles,
 * screen shake, and HUD telemetry callbacks.
 */

import { soundManager } from './sound';
import {
  CAR_LIVERIES,
  CarLivery,
  CarLiveryId,
  FloatingText,
  GameStats,
  GameStatus,
  HIGH_SCORE_STORAGE_KEY,
  InputState,
  Obstacle,
  ObstacleKind,
  Particle,
  Pickup,
  PickupKind,
} from './types';

export const CANVAS_WIDTH = 480;
export const CANVAS_HEIGHT = 760;

const ROAD_LEFT = 64;
const ROAD_RIGHT = 416;
const ROAD_WIDTH = ROAD_RIGHT - ROAD_LEFT; // 352
const LANE_COUNT = 4;
const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT; // 88

const PLAYER_WIDTH = 42;
const PLAYER_HEIGHT = 78;
const MAX_LIVES = 3;
const NITRO_DURATION = 4.2; // seconds
const INVULNERABLE_DURATION = 1.6; // seconds

interface TrafficTemplate {
  kind: ObstacleKind;
  width: number;
  height: number;
  baseSpeed: number;
  colors: Array<{ body: string; accent: string }>;
}

const TRAFFIC_TEMPLATES: TrafficTemplate[] = [
  {
    kind: 'sedan',
    width: 40,
    height: 74,
    baseSpeed: 210,
    colors: [
      { body: '#64748B', accent: '#94A3B8' },
      { body: '#475569', accent: '#CBD5E1' },
      { body: '#0284C7', accent: '#38BDF8' },
    ],
  },
  {
    kind: 'suv',
    width: 46,
    height: 84,
    baseSpeed: 185,
    colors: [
      { body: '#334155', accent: '#64748B' },
      { body: '#7C3AED', accent: '#A78BFA' },
    ],
  },
  {
    kind: 'sports',
    width: 40,
    height: 72,
    baseSpeed: 285,
    colors: [
      { body: '#EAB308', accent: '#FEF08A' },
      { body: '#EC4899', accent: '#F9A8D4' },
    ],
  },
  {
    kind: 'truck',
    width: 52,
    height: 118,
    baseSpeed: 145,
    colors: [
      { body: '#CBD5E1', accent: '#475569' },
      { body: '#94A3B8', accent: '#1E293B' },
    ],
  },
];

export class HighwayGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onStatsUpdate: (stats: GameStats) => void;
  private onStatusChange: (status: GameStatus) => void;

  private status: GameStatus = 'TITLE_MENU';
  private livery: CarLivery = CAR_LIVERIES[0];
  private rafId: number | null = null;
  private lastTimestamp = 0;

  // Player state
  private playerX = CANVAS_WIDTH / 2;
  private playerY = 585;
  private playerVx = 0;
  private playerTilt = 0;
  private wheelTurn = 0;
  private roadSpeed = 360; // px/s
  private invulnTimer = 0;
  private nitroTimer = 0;

  // Scoring & progression
  private score = 0;
  private highScore = 0;
  private isNewHighScore = false;
  private elapsedSeconds = 0;
  private lives = MAX_LIVES;
  private coinsCollected = 0;

  // World scroll & spawners
  private roadOffset = 0;
  private spawnTimer = 0.8;
  private pickupTimer = 1.4;
  private nextEntityId = 1;
  private lastStatsEmit = 0;

  // Camera shake
  private shakeTimer = 0;
  private shakeIntensity = 0;

  // Entities
  private obstacles: Obstacle[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];

  // Input state
  private input: InputState = {
    left: false,
    right: false,
    accelerate: false,
    brake: false,
  };

  constructor(
    canvas: HTMLCanvasElement,
    onStatsUpdate: (stats: GameStats) => void,
    onStatusChange: (status: GameStatus) => void
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.onStatsUpdate = onStatsUpdate;
    this.onStatusChange = onStatusChange;

    this.highScore = this.loadHighScore();
    this.configureCanvasResolution();
    this.emitStats();
    this.startLoop();
  }

  /** Configures HiDPI backing store while preserving logical 480x760 coordinates. */
  public configureCanvasResolution(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = CANVAS_WIDTH * dpr;
    this.canvas.height = CANVAS_HEIGHT * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public setLivery(liveryId: CarLiveryId): void {
    const found = CAR_LIVERIES.find((c) => c.id === liveryId);
    if (found) {
      this.livery = found;
    }
  }

  public setInput(partial: Partial<InputState>): void {
    this.input = { ...this.input, ...partial };
  }

  public clearInputs(): void {
    this.input = { left: false, right: false, accelerate: false, brake: false };
  }

  public startGame(): void {
    soundManager.unlock();
    soundManager.playStart();
    this.resetWorld();
    this.status = 'PLAYING';
    this.onStatusChange(this.status);
    this.emitStats();
  }

  public pauseGame(): void {
    if (this.status !== 'PLAYING') return;
    this.status = 'PAUSED';
    this.clearInputs();
    soundManager.updateEngine(0, false, false);
    this.onStatusChange(this.status);
  }

  public resumeGame(): void {
    if (this.status !== 'PAUSED') return;
    soundManager.unlock();
    this.status = 'PLAYING';
    this.lastTimestamp = performance.now();
    this.onStatusChange(this.status);
  }

  public togglePause(): void {
    if (this.status === 'PLAYING') {
      this.pauseGame();
    } else if (this.status === 'PAUSED') {
      this.resumeGame();
    }
  }

  public getStatus(): GameStatus {
    return this.status;
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    soundManager.updateEngine(0, false, false);
  }

  private resetWorld(): void {
    this.playerX = ROAD_LEFT + LANE_WIDTH * 1.5;
    this.playerY = 585;
    this.playerVx = 0;
    this.playerTilt = 0;
    this.wheelTurn = 0;
    this.roadSpeed = 380;
    this.invulnTimer = 0;
    this.nitroTimer = 0;

    this.score = 0;
    this.isNewHighScore = false;
    this.elapsedSeconds = 0;
    this.lives = MAX_LIVES;
    this.coinsCollected = 0;

    this.spawnTimer = 0.65;
    this.pickupTimer = 1.2;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;

    this.obstacles = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.clearInputs();
  }

  private loadHighScore(): number {
    try {
      const saved = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
      const parsed = saved ? parseInt(saved, 10) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  private saveHighScore(value: number): void {
    try {
      localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(Math.floor(value)));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      // Clamp dt to 50ms max so tab switches never cause physics tunneling
      const dt = Math.min((now - this.lastTimestamp) / 1000, 0.05);
      this.lastTimestamp = now;

      if (this.status === 'PLAYING') {
        this.update(dt, now);
      } else if (this.status === 'TITLE_MENU') {
        // Gentle idle road scroll on start menu for immediate visual polish
        this.roadOffset = (this.roadOffset + 220 * dt) % 120;
      }

      this.render(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number, now: number): void {
    this.elapsedSeconds += dt;
    const difficulty = Math.min(1, this.elapsedSeconds / 95); // Ramps smoothly over ~95s

    // Update timers
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.nitroTimer > 0) this.nitroTimer = Math.max(0, this.nitroTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    const isNitro = this.nitroTimer > 0;

    // 1. Speed & Longitudinal Control (Accelerate, Cruise, Brake/Reverse)
    const minCruiseSpeed = 135;
    const baseCruiseSpeed = 370 + difficulty * 130;
    const maxThrottleSpeed = 660 + difficulty * 140;
    const nitroSpeed = 930;

    let targetSpeed = baseCruiseSpeed;
    let targetY = 585;

    if (isNitro) {
      targetSpeed = nitroSpeed;
      targetY = 520;
    } else if (this.input.accelerate && !this.input.brake) {
      targetSpeed = maxThrottleSpeed;
      targetY = 535;
    } else if (this.input.brake && !this.input.accelerate) {
      targetSpeed = minCruiseSpeed;
      targetY = 655;
    }

    const accelRate = isNitro ? 7.5 : this.input.brake ? 6.5 : 4.2;
    this.roadSpeed += (targetSpeed - this.roadSpeed) * Math.min(1, accelRate * dt);
    this.playerY += (targetY - this.playerY) * Math.min(1, 5.2 * dt);

    // 2. Lateral Steering Control
    const steerInput = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const maxLateralSpeed = isNitro ? 420 : 345;
    const targetVx = steerInput * maxLateralSpeed;
    const steerResponsiveness = steerInput !== 0 ? 15 : 12;
    this.playerVx += (targetVx - this.playerVx) * Math.min(1, steerResponsiveness * dt);
    this.playerX += this.playerVx * dt;

    // Keep car inside road boundaries with gentle bounce on kerb touch
    const minX = ROAD_LEFT + PLAYER_WIDTH / 2 + 6;
    const maxX = ROAD_RIGHT - PLAYER_WIDTH / 2 - 6;
    if (this.playerX < minX) {
      this.playerX = minX;
      this.playerVx = Math.max(0, this.playerVx * -0.2);
    } else if (this.playerX > maxX) {
      this.playerX = maxX;
      this.playerVx = Math.min(0, this.playerVx * -0.2);
    }

    // Visual tilt & wheel turn feedback
    this.playerTilt = (this.playerVx / maxLateralSpeed) * 0.14;
    this.wheelTurn += (steerInput * 0.35 - this.wheelTurn) * Math.min(1, 14 * dt);

    // Scroll highway markings
    this.roadOffset = (this.roadOffset + this.roadSpeed * dt) % 120;

    // Score increments based on distance covered
    const distancePoints = (this.roadSpeed / 100) * dt * 16;
    this.addScore(distancePoints);

    // Sound engine hum update
    const speedRatio = (this.roadSpeed - 100) / 600;
    soundManager.updateEngine(speedRatio, true, isNitro);

    // Exhaust / nitro / brake particles
    if (isNitro && Math.random() < 0.85) {
      this.spawnExhaustParticle(true);
    } else if (this.input.accelerate && Math.random() < 0.35) {
      this.spawnExhaustParticle(false);
    }

    // 3. Spawning Obstacles & Pickups
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnObstacleWave(difficulty);
      const minInterval = Math.max(0.42, 0.92 - difficulty * 0.42);
      const maxInterval = Math.max(0.7, 1.38 - difficulty * 0.52);
      this.spawnTimer = minInterval + Math.random() * (maxInterval - minInterval);
    }

    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.spawnPickup();
      this.pickupTimer = 1.25 + Math.random() * 1.4;
    }

    // 4. Update Obstacles & Traffic Spacing
    this.updateObstacles(dt, isNitro);

    // 5. Update Pickups
    this.updatePickups(dt);

    // 6. Update Particles & Floating Texts
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);

    // Emit HUD state smoothly (~20Hz to keep React ultra-fast while canvas runs 60fps)
    if (now - this.lastStatsEmit > 45) {
      this.lastStatsEmit = now;
      this.emitStats();
    }
  }

  private addScore(points: number): void {
    this.score += points;
    if (Math.floor(this.score) > this.highScore) {
      this.highScore = Math.floor(this.score);
      this.isNewHighScore = true;
    }
  }

  private spawnObstacleWave(difficulty: number): void {
    // Check which lanes are currently clear near the top spawn zone
    const availableLanes: number[] = [];
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const blocked = this.obstacles.some(
        (obs) => obs.lane === lane && obs.y < 120
      );
      if (!blocked) availableLanes.push(lane);
    }

    if (availableLanes.length === 0) return;

    // Guarantee at least 1 open lane across the road
    const maxSpawn = Math.min(availableLanes.length - 1, difficulty > 0.45 ? 2 : 1);
    const count = availableLanes.length <= 1 ? 0 : Math.random() < 0.35 && maxSpawn >= 2 ? 2 : 1;

    for (let i = 0; i < count; i++) {
      const pickIdx = Math.floor(Math.random() * availableLanes.length);
      const lane = availableLanes.splice(pickIdx, 1)[0];
      const laneCenterX = ROAD_LEFT + LANE_WIDTH * (lane + 0.5);

      const roll = Math.random();
      if (roll < 0.16) {
        // Road cone
        this.obstacles.push({
          id: this.nextEntityId++,
          kind: 'cone',
          lane,
          x: laneCenterX + (Math.random() - 0.5) * 18,
          y: -50,
          width: 28,
          height: 28,
          speed: 0,
          color: '#F97316',
          accentColor: '#FFFFFF',
          nearMissed: false,
          knockedOut: false,
          vx: 0,
          vy: 0,
          rotation: 0,
        });
      } else if (roll < 0.28) {
        // Construction barrier
        this.obstacles.push({
          id: this.nextEntityId++,
          kind: 'barrier',
          lane,
          x: laneCenterX,
          y: -60,
          width: 66,
          height: 24,
          speed: 0,
          color: '#DC2626',
          accentColor: '#F8FAFC',
          nearMissed: false,
          knockedOut: false,
          vx: 0,
          vy: 0,
          rotation: 0,
        });
      } else {
        // Traffic vehicle
        const tpl = TRAFFIC_TEMPLATES[Math.floor(Math.random() * TRAFFIC_TEMPLATES.length)];
        const palette = tpl.colors[Math.floor(Math.random() * tpl.colors.length)];
        const speedVariance = (Math.random() - 0.5) * 35 + difficulty * 45;

        this.obstacles.push({
          id: this.nextEntityId++,
          kind: tpl.kind,
          lane,
          x: laneCenterX,
          y: -tpl.height - 20,
          width: tpl.width,
          height: tpl.height,
          speed: tpl.baseSpeed + speedVariance,
          color: palette.body,
          accentColor: palette.accent,
          nearMissed: false,
          knockedOut: false,
          vx: 0,
          vy: 0,
          rotation: 0,
        });
      }
    }
  }

  private spawnPickup(): void {
    const lane = Math.floor(Math.random() * LANE_COUNT);
    const x = ROAD_LEFT + LANE_WIDTH * (lane + 0.5);
    const y = -40;

    // Avoid spawning directly inside an existing obstacle at the top
    const overlapping = this.obstacles.some(
      (o) => Math.abs(o.x - x) < 42 && Math.abs(o.y - y) < 85
    );
    if (overlapping) return;

    let kind: PickupKind = 'coin';
    const roll = Math.random();
    if (this.lives < MAX_LIVES && roll < 0.14) {
      kind = 'repair';
    } else if (roll > 0.8) {
      kind = 'nitro';
    }

    this.pickups.push({
      id: this.nextEntityId++,
      kind,
      x,
      y,
      radius: kind === 'coin' ? 14 : 17,
      pulsePhase: Math.random() * Math.PI * 2,
    });
  }

  private updateObstacles(dt: number, isNitro: boolean): void {
    // Player hitbox (inset ~16% for crisp fair arcade dodging)
    const pHalfW = PLAYER_WIDTH * 0.41;
    const pHalfH = PLAYER_HEIGHT * 0.42;

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];

      if (obs.knockedOut) {
        obs.x += obs.vx * dt;
        obs.y += obs.vy * dt;
        obs.rotation += 8 * dt;
        if (obs.y > CANVAS_HEIGHT + 160 || obs.x < -120 || obs.x > CANVAS_WIDTH + 120) {
          this.obstacles.splice(i, 1);
        }
        continue;
      }

      // Traffic cars slow down if catching up to a slower obstacle ahead in the same lane
      if (obs.speed > 0) {
        for (let j = 0; j < this.obstacles.length; j++) {
          if (i === j) continue;
          const other = this.obstacles[j];
          if (!other.knockedOut && other.lane === obs.lane && other.y > obs.y) {
            const gap = other.y - other.height / 2 - (obs.y + obs.height / 2);
            if (gap < 48 && gap > -10) {
              obs.speed = Math.min(obs.speed, other.speed);
            }
          }
        }
      }

      // Relative vertical motion against player's road speed
      const relativeSpeed = this.roadSpeed - obs.speed;
      obs.y += relativeSpeed * dt;

      if (obs.y > CANVAS_HEIGHT + 150 || obs.y < -320) {
        this.obstacles.splice(i, 1);
        continue;
      }

      // AABB collision check
      const oHalfW = obs.width * 0.43;
      const oHalfH = obs.height * 0.43;
      const dx = Math.abs(this.playerX - obs.x);
      const dy = Math.abs(this.playerY - obs.y);

      if (dx < pHalfW + oHalfW && dy < pHalfH + oHalfH) {
        if (isNitro) {
          // Smash obstacle aside during Nitro Boost
          obs.knockedOut = true;
          obs.vx = (obs.x >= this.playerX ? 1 : -1) * (280 + Math.random() * 140);
          obs.vy = -180;
          this.addScore(60);
          this.spawnExplosion(obs.x, obs.y, '#F59E0B', 14);
          this.addFloatingText(obs.x, obs.y - 20, '+60 SMASH', '#FBBF24');
          this.triggerShake(0.14, 5);
          soundManager.playCrash();
        } else if (this.invulnTimer <= 0) {
          this.handlePlayerCrash(obs);
          if (obs.kind === 'cone' || obs.kind === 'barrier') {
            obs.knockedOut = true;
            obs.vx = (obs.x >= this.playerX ? 1 : -1) * 220;
            obs.vy = -100;
          }
        }
      } else if (
        !obs.nearMissed &&
        obs.speed > 0 &&
        dy < pHalfH + oHalfH &&
        dx < pHalfW + oHalfW + 22 &&
        this.roadSpeed > 420
      ) {
        obs.nearMissed = true;
        this.addScore(25);
        this.addFloatingText(this.playerX, this.playerY - 52, 'NEAR MISS +25', '#38BDF8');
        soundManager.playNearMiss();
      }
    }
  }

  private handlePlayerCrash(obs: Obstacle): void {
    this.lives -= 1;
    this.invulnTimer = INVULNERABLE_DURATION;
    this.roadSpeed = Math.max(180, this.roadSpeed * 0.55);
    this.triggerShake(0.32, 11);

    const impactX = (this.playerX + obs.x) / 2;
    const impactY = (this.playerY + obs.y) / 2;
    this.spawnExplosion(impactX, impactY, '#EF4444', 22);
    this.spawnExplosion(impactX, impactY, '#FDE047', 10);

    if (this.lives <= 0) {
      this.lives = 0;
      soundManager.playCrash();
      soundManager.playGameOver();
      soundManager.updateEngine(0, false, false);
      this.saveHighScore(this.highScore);
      this.status = 'GAME_OVER';
      this.clearInputs();
      this.onStatusChange(this.status);
      this.emitStats();
    } else {
      soundManager.playCrash();
      this.addFloatingText(this.playerX, this.playerY - 48, '-1 LIFE', '#F87171');
      this.emitStats();
    }
  }

  private updatePickups(dt: number): void {
    const pHalfW = PLAYER_WIDTH * 0.5;
    const pHalfH = PLAYER_HEIGHT * 0.5;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const item = this.pickups[i];
      item.y += this.roadSpeed * dt;
      item.pulsePhase += dt * 6;

      if (item.y > CANVAS_HEIGHT + 60) {
        this.pickups.splice(i, 1);
        continue;
      }

      const dx = Math.abs(this.playerX - item.x);
      const dy = Math.abs(this.playerY - item.y);

      if (dx < pHalfW + item.radius && dy < pHalfH + item.radius) {
        if (item.kind === 'coin') {
          this.coinsCollected += 1;
          this.addScore(50);
          soundManager.playCoin();
          this.spawnExplosion(item.x, item.y, '#FBBF24', 10);
          this.addFloatingText(item.x, item.y - 14, '+50 COIN', '#FDE047');
        } else if (item.kind === 'nitro') {
          this.nitroTimer = NITRO_DURATION;
          this.addScore(100);
          soundManager.playBoost();
          this.spawnExplosion(item.x, item.y, '#38BDF8', 16);
          this.addFloatingText(item.x, item.y - 16, 'NITRO BOOST!', '#38BDF8');
        } else if (item.kind === 'repair') {
          if (this.lives < MAX_LIVES) {
            this.lives += 1;
            this.addFloatingText(item.x, item.y - 16, '+1 LIFE', '#34D399');
          } else {
            this.addScore(100);
            this.addFloatingText(item.x, item.y - 16, '+100 SHIELD', '#34D399');
          }
          soundManager.playRepair();
          this.spawnExplosion(item.x, item.y, '#10B981', 14);
        }

        this.pickups.splice(i, 1);
        this.emitStats();
      }
    }
  }

  private spawnExhaustParticle(isNitro: boolean): void {
    const spread = isNitro ? 14 : 6;
    this.particles.push({
      x: this.playerX + (Math.random() - 0.5) * spread,
      y: this.playerY + PLAYER_HEIGHT * 0.48,
      vx: (Math.random() - 0.5) * 35,
      vy: 120 + Math.random() * 140,
      size: isNitro ? 5 + Math.random() * 5 : 3 + Math.random() * 3,
      alpha: 0.85,
      life: 0,
      maxLife: isNitro ? 0.28 : 0.22,
      color: isNitro ? (Math.random() > 0.4 ? '#38BDF8' : '#F59E0B') : '#94A3B8',
    });
  }

  private spawnExplosion(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 210;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3 + Math.random() * 4.5,
        alpha: 1,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        color,
      });
    }
  }

  private addFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x: Math.max(70, Math.min(CANVAS_WIDTH - 70, x)),
      y,
      vy: -65,
      text,
      color,
      life: 0,
      maxLife: 0.85,
    });
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = 1 - p.life / p.maxLife;
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
    }
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = duration;
    this.shakeIntensity = intensity;
  }

  private emitStats(): void {
    const speedKmh = Math.round((this.roadSpeed / 930) * 320);
    this.onStatsUpdate({
      score: Math.floor(this.score),
      highScore: this.highScore,
      speedKmh,
      elapsedSeconds: this.elapsedSeconds,
      lives: this.lives,
      maxLives: MAX_LIVES,
      coinsCollected: this.coinsCollected,
      nitroRatio: this.nitroTimer / NITRO_DURATION,
      isNitroActive: this.nitroTimer > 0,
      isNewHighScore: this.isNewHighScore,
    });
  }

  // =========================================================================
  // RENDERING PIPELINE
  // =========================================================================

  private render(now: number): void {
    const ctx = this.ctx;
    ctx.save();

    // Screen shake offset
    if (this.shakeTimer > 0) {
      const decay = this.shakeTimer / 0.32;
      const mag = this.shakeIntensity * decay;
      const sx = (Math.random() * 2 - 1) * mag;
      const sy = (Math.random() * 2 - 1) * mag;
      ctx.translate(sx, sy);
    }

    this.drawHighway(ctx);
    this.drawPickups(ctx);
    this.drawObstacles(ctx);
    this.drawPlayerCar(ctx, now);
    this.drawParticles(ctx);
    this.drawSpeedLines(ctx);
    this.drawFloatingTexts(ctx);

    ctx.restore();
  }

  private drawHighway(ctx: CanvasRenderingContext2D): void {
    // 1. Dark night-slate roadside terrain
    ctx.fillStyle = '#0E1522';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Subtle roadside shoulder grass strips
    ctx.fillStyle = '#13202E';
    ctx.fillRect(0, 0, ROAD_LEFT - 12, CANVAS_HEIGHT);
    ctx.fillRect(ROAD_RIGHT + 12, 0, CANVAS_WIDTH - (ROAD_RIGHT + 12), CANVAS_HEIGHT);

    // 2. Asphalt road surface
    ctx.fillStyle = '#1E2532';
    ctx.fillRect(ROAD_LEFT, 0, ROAD_WIDTH, CANVAS_HEIGHT);

    // Subtle center track sheen
    const roadGrad = ctx.createLinearGradient(ROAD_LEFT, 0, ROAD_RIGHT, 0);
    roadGrad.addColorStop(0, 'rgba(0,0,0,0.22)');
    roadGrad.addColorStop(0.5, 'rgba(255,255,255,0.03)');
    roadGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(ROAD_LEFT, 0, ROAD_WIDTH, CANVAS_HEIGHT);

    // 3. Red & white racing kerbs along road edges
    const kerbHeight = 30;
    const kerbOffset = (this.roadOffset % (kerbHeight * 2));
    for (let y = -kerbHeight * 2 + kerbOffset; y < CANVAS_HEIGHT + kerbHeight; y += kerbHeight) {
      const index = Math.floor((y - kerbOffset) / kerbHeight);
      ctx.fillStyle = Math.abs(index) % 2 === 0 ? '#DC2626' : '#E2E8F0';
      ctx.fillRect(ROAD_LEFT - 10, y, 10, kerbHeight);
      ctx.fillRect(ROAD_RIGHT, y, 10, kerbHeight);
    }

    // Solid white edge lines
    ctx.fillStyle = 'rgba(248, 250, 252, 0.75)';
    ctx.fillRect(ROAD_LEFT + 1, 0, 2, CANVAS_HEIGHT);
    ctx.fillRect(ROAD_RIGHT - 3, 0, 2, CANVAS_HEIGHT);

    // 4. Scrolling dashed lane dividers (3 inner dividers for 4 lanes)
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    const dashLen = 46;
    const gapLen = 74;
    const cycle = dashLen + gapLen; // 120
    const startY = (this.roadOffset % cycle) - cycle;

    for (let lane = 1; lane < LANE_COUNT; lane++) {
      const dividerX = ROAD_LEFT + lane * LANE_WIDTH - 2;
      for (let y = startY; y < CANVAS_HEIGHT; y += cycle) {
        ctx.fillRect(dividerX, y, 4, dashLen);
      }
    }

    // 5. Roadside streetlight poles & warm road edge glow pools
    const poleSpacing = 240;
    const poleStart = (this.roadOffset * 2) % poleSpacing - poleSpacing;
    for (let y = poleStart; y < CANVAS_HEIGHT + 80; y += poleSpacing) {
      // Left lamp glow
      const leftGlow = ctx.createRadialGradient(ROAD_LEFT - 16, y, 2, ROAD_LEFT - 16, y, 56);
      leftGlow.addColorStop(0, 'rgba(251, 191, 36, 0.16)');
      leftGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = leftGlow;
      ctx.fillRect(ROAD_LEFT - 72, y - 56, 112, 112);

      // Right lamp glow
      const rightGlow = ctx.createRadialGradient(ROAD_RIGHT + 16, y, 2, ROAD_RIGHT + 16, y, 56);
      rightGlow.addColorStop(0, 'rgba(251, 191, 36, 0.16)');
      rightGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = rightGlow;
      ctx.fillRect(ROAD_RIGHT - 40, y - 56, 112, 112);

      // Lamp posts
      ctx.fillStyle = '#475569';
      ctx.fillRect(18, y - 3, 28, 6);
      ctx.fillRect(CANVAS_WIDTH - 46, y - 3, 28, 6);
      ctx.fillStyle = '#FCD34D';
      ctx.beginPath();
      ctx.arc(46, y, 4, 0, Math.PI * 2);
      ctx.arc(CANVAS_WIDTH - 46, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D): void {
    for (const item of this.pickups) {
      const pulse = 1 + Math.sin(item.pulsePhase) * 0.09;
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(pulse, pulse);

      if (item.kind === 'coin') {
        // Outer glow
        ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius + 5, 0, Math.PI * 2);
        ctx.fill();

        // Gold coin body
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius - 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#B45309';
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 1);
      } else if (item.kind === 'nitro') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius + 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#0284C7';
        ctx.beginPath();
        ctx.roundRect(-12, -15, 24, 30, 7);
        ctx.fill();

        ctx.strokeStyle = '#7DD3FC';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Lightning bolt icon
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(2, -9);
        ctx.lineTo(-6, 1);
        ctx.lineTo(0, 1);
        ctx.lineTo(-2, 9);
        ctx.lineTo(6, -1);
        ctx.lineTo(0, -1);
        ctx.closePath();
        ctx.fill();
      } else {
        // Repair / Shield pickup
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius + 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#059669';
        ctx.beginPath();
        ctx.roundRect(-14, -14, 28, 28, 7);
        ctx.fill();

        ctx.strokeStyle = '#6EE7B7';
        ctx.lineWidth = 2;
        ctx.stroke();

        // White medical/repair cross
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-2.5, -8, 5, 16);
        ctx.fillRect(-8, -2.5, 16, 5);
      }

      ctx.restore();
    }
  }

  private drawObstacles(ctx: CanvasRenderingContext2D): void {
    for (const obs of this.obstacles) {
      ctx.save();
      ctx.translate(obs.x, obs.y);
      ctx.rotate(obs.rotation);

      if (obs.kind === 'cone') {
        // Traffic cone
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.arc(2, 3, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#EA580C';
        ctx.beginPath();
        ctx.roundRect(-12, -12, 24, 24, 5);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#F97316';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (obs.kind === 'barrier') {
        // Striped highway barrier
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(-obs.width / 2 + 2, -obs.height / 2 + 4, obs.width, obs.height);

        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.roundRect(-obs.width / 2, -obs.height / 2, obs.width, obs.height, 4);
        ctx.fill();

        // Diagonal hazard stripes
        ctx.fillStyle = '#F8FAFC';
        for (let sx = -obs.width / 2 + 6; sx < obs.width / 2 - 8; sx += 18) {
          ctx.fillRect(sx, -obs.height / 2 + 3, 8, obs.height - 6);
        }
      } else {
        this.drawTrafficVehicle(ctx, obs);
      }

      ctx.restore();
    }
  }

  private drawTrafficVehicle(ctx: CanvasRenderingContext2D, obs: Obstacle): void {
    const w = obs.width;
    const h = obs.height;
    const halfW = w / 2;
    const halfH = h / 2;

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.roundRect(-halfW + 3, -halfH + 5, w, h, 9);
    ctx.fill();

    // Wheels
    ctx.fillStyle = '#090D16';
    const wheelW = 5;
    const wheelH = 14;
    ctx.fillRect(-halfW - 2, -halfH + 10, wheelW, wheelH);
    ctx.fillRect(halfW - 3, -halfH + 10, wheelW, wheelH);
    ctx.fillRect(-halfW - 2, halfH - 24, wheelW, wheelH);
    ctx.fillRect(halfW - 3, halfH - 24, wheelW, wheelH);

    if (obs.kind === 'truck') {
      // Cab
      ctx.fillStyle = obs.accentColor;
      ctx.beginPath();
      ctx.roundRect(-halfW + 2, -halfH, w - 4, 30, 7);
      ctx.fill();

      // Windshield
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(-halfW + 6, -halfH + 6, w - 12, 12, 3);
      ctx.fill();

      // Cargo trailer
      ctx.fillStyle = obs.color;
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH + 28, w, h - 28, 4);
      ctx.fill();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-halfW + 4, -halfH + 34, w - 8, h - 40);
    } else {
      // Car body
      ctx.fillStyle = obs.color;
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH, w, h, 10);
      ctx.fill();

      // Roof / cabin
      ctx.fillStyle = obs.accentColor;
      ctx.beginPath();
      ctx.roundRect(-halfW + 5, -halfH + 18, w - 10, h - 38, 6);
      ctx.fill();

      // Front & rear windshields
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(-halfW + 6, -halfH + 12, w - 12, 13, 3);
      ctx.roundRect(-halfW + 7, halfH - 22, w - 14, 10, 3);
      ctx.fill();
    }

    // Taillights (glowing red facing player)
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(-halfW + 5, halfH - 4, 9, 4);
    ctx.fillRect(halfW - 14, halfH - 4, 9, 4);

    // Headlights
    ctx.fillStyle = '#FEF08A';
    ctx.fillRect(-halfW + 5, -halfH, 8, 3);
    ctx.fillRect(halfW - 13, -halfH, 8, 3);
  }

  private drawPlayerCar(ctx: CanvasRenderingContext2D, now: number): void {
    // Invulnerability blink after crash
    if (this.invulnTimer > 0 && Math.floor(now / 90) % 2 === 0) {
      return;
    }

    const w = PLAYER_WIDTH;
    const h = PLAYER_HEIGHT;
    const halfW = w / 2;
    const halfH = h / 2;
    const isNitro = this.nitroTimer > 0;

    ctx.save();
    ctx.translate(this.playerX, this.playerY);
    ctx.rotate(this.playerTilt);

    // Headlight illumination cones onto road ahead
    const beamGrad = ctx.createLinearGradient(0, -halfH, 0, -halfH - 170);
    beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.22)');
    beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(-halfW + 6, -halfH);
    ctx.lineTo(-halfW - 34, -halfH - 170);
    ctx.lineTo(halfW + 34, -halfH - 170);
    ctx.lineTo(halfW - 6, -halfH);
    ctx.closePath();
    ctx.fill();

    // Nitro aerodynamic shield glow
    if (isNitro) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, halfW + 10, halfH + 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.roundRect(-halfW + 3, -halfH + 6, w, h, 10);
    ctx.fill();

    // Rear wheels
    ctx.fillStyle = '#090D16';
    ctx.fillRect(-halfW - 3, halfH - 24, 5, 15);
    ctx.fillRect(halfW - 2, halfH - 24, 5, 15);

    // Front wheels (rotated slightly when steering)
    for (const wx of [-halfW - 0.5, halfW + 0.5]) {
      ctx.save();
      ctx.translate(wx, -halfH + 17);
      ctx.rotate(this.wheelTurn);
      ctx.fillStyle = '#090D16';
      ctx.fillRect(-2.5, -7.5, 5, 15);
      ctx.restore();
    }

    // Main chassis body
    ctx.fillStyle = this.livery.body;
    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, w, h, 11);
    ctx.fill();

    // Hood highlights
    ctx.fillStyle = this.livery.accent;
    ctx.beginPath();
    ctx.roundRect(-halfW + 2, -halfH + 2, w - 4, h - 6, 9);
    ctx.fill();

    // Twin racing stripe
    ctx.fillStyle = this.livery.stripe;
    ctx.fillRect(-5, -halfH + 2, 3.5, h - 4);
    ctx.fillRect(1.5, -halfH + 2, 3.5, h - 4);

    // Cabin / cockpit glass
    ctx.fillStyle = '#0B1120';
    ctx.beginPath();
    ctx.roundRect(-halfW + 6, -halfH + 16, w - 12, h - 34, 7);
    ctx.fill();

    // Windshield reflection
    ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.beginPath();
    ctx.moveTo(-halfW + 8, -halfH + 18);
    ctx.lineTo(halfW - 8, -halfH + 18);
    ctx.lineTo(halfW - 11, -halfH + 28);
    ctx.lineTo(-halfW + 11, -halfH + 28);
    ctx.closePath();
    ctx.fill();

    // Roof panel
    ctx.fillStyle = this.livery.body;
    ctx.beginPath();
    ctx.roundRect(-halfW + 9, -halfH + 30, w - 18, 22, 4);
    ctx.fill();

    // Rear spoiler wing
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-halfW - 1, halfH - 8, w + 2, 6, 2);
    ctx.fill();

    // Headlights
    ctx.fillStyle = '#FEF9C3';
    ctx.fillRect(-halfW + 5, -halfH + 1, 9, 4);
    ctx.fillRect(halfW - 14, -halfH + 1, 9, 4);

    // Brake taillights (brighter when braking)
    const isBraking = this.input.brake;
    ctx.fillStyle = isBraking ? '#FF2E2E' : '#B91C1C';
    ctx.fillRect(-halfW + 5, halfH - 3, 10, 3);
    ctx.fillRect(halfW - 15, halfH - 3, 10, 3);

    if (isBraking) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
      ctx.beginPath();
      ctx.arc(-halfW + 10, halfH + 2, 10, 0, Math.PI * 2);
      ctx.arc(halfW - 10, halfH + 2, 10, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSpeedLines(ctx: CanvasRenderingContext2D): void {
    if (this.roadSpeed < 560 && this.nitroTimer <= 0) return;

    const intensity = this.nitroTimer > 0 ? 0.35 : (this.roadSpeed - 560) / 350 * 0.18;
    ctx.save();
    ctx.strokeStyle = this.nitroTimer > 0
      ? `rgba(125, 211, 252, ${intensity})`
      : `rgba(248, 250, 252, ${intensity})`;
    ctx.lineWidth = 2;

    const timeSeed = Math.floor(performance.now() / 45);
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? 18 + (i * 11) % 36 : CANVAS_WIDTH - 18 - ((i * 13) % 36);
      const y = ((timeSeed * 97 + i * 137) % CANVAS_HEIGHT);
      ctx.beginPath();
      ctx.moveTo(side, y);
      ctx.lineTo(side, y + 48);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    for (const ft of this.floatingTexts) {
      const alpha = Math.max(0, 1 - ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#090D16';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}
