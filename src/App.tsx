import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Coins,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CANVAS_HEIGHT, CANVAS_WIDTH, HighwayGameEngine } from './game/engine';
import { soundManager } from './game/sound';
import {
  CAR_LIVERIES,
  CarLiveryId,
  GameStats,
  GameStatus,
  HIGH_SCORE_STORAGE_KEY,
  InputState,
} from './game/types';

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getInitialHighScore(): number {
  try {
    const saved = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
    const parsed = saved ? parseInt(saved, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<HighwayGameEngine | null>(null);

  const [status, setStatus] = useState<GameStatus>('TITLE_MENU');
  const [selectedLivery, setSelectedLivery] = useState<CarLiveryId>('crimson');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [pressedControls, setPressedControls] = useState<InputState>({
    left: false,
    right: false,
    accelerate: false,
    brake: false,
  });

  const [stats, setStats] = useState<GameStats>(() => ({
    score: 0,
    highScore: getInitialHighScore(),
    speedKmh: 0,
    elapsedSeconds: 0,
    lives: 3,
    maxLives: 3,
    coinsCollected: 0,
    nitroRatio: 0,
    isNitroActive: false,
    isNewHighScore: false,
  }));

  // Initialize Canvas Game Engine once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new HighwayGameEngine(
      canvas,
      (nextStats) => setStats(nextStats),
      (nextStatus) => setStatus(nextStatus)
    );
    engineRef.current = engine;

    const handleResize = () => {
      engine.configureCanvasResolution();
    };

    const handleVisibilityChange = () => {
      if (document.hidden && engine.getStatus() === 'PLAYING') {
        engine.pauseGame();
      }
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      engine.destroy();
      soundManager.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync car livery selection with engine
  useEffect(() => {
    engineRef.current?.setLivery(selectedLivery);
  }, [selectedLivery]);

  // Keyboard controls (Arrow keys, WASD, Pause with P/Escape/Space)
  useEffect(() => {
    const updateKey = (code: string, isDown: boolean): boolean => {
      switch (code) {
        case 'ArrowLeft':
        case 'KeyA':
          engineRef.current?.setInput({ left: isDown });
          setPressedControls((prev) => ({ ...prev, left: isDown }));
          return true;
        case 'ArrowRight':
        case 'KeyD':
          engineRef.current?.setInput({ right: isDown });
          setPressedControls((prev) => ({ ...prev, right: isDown }));
          return true;
        case 'ArrowUp':
        case 'KeyW':
          engineRef.current?.setInput({ accelerate: isDown });
          setPressedControls((prev) => ({ ...prev, accelerate: isDown }));
          return true;
        case 'ArrowDown':
        case 'KeyS':
          engineRef.current?.setInput({ brake: isDown });
          setPressedControls((prev) => ({ ...prev, brake: isDown }));
          return true;
        default:
          return false;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (engineRef.current?.getStatus() === 'PLAYING' || engineRef.current?.getStatus() === 'PAUSED') {
          e.preventDefault();
          engineRef.current.togglePause();
        }
        return;
      }

      if (e.code === 'Space' || e.code === 'Enter') {
        const current = engineRef.current?.getStatus();
        if (current === 'TITLE_MENU' || current === 'GAME_OVER') {
          e.preventDefault();
          engineRef.current?.startGame();
          return;
        }
        if (e.code === 'Space' && (current === 'PLAYING' || current === 'PAUSED')) {
          e.preventDefault();
          engineRef.current?.togglePause();
          return;
        }
      }

      if (updateKey(e.code, true)) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (updateKey(e.code, false)) {
        e.preventDefault();
      }
    };

    const onBlur = () => {
      engineRef.current?.clearInputs();
      setPressedControls({ left: false, right: false, accelerate: false, brake: false });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const handleControlPress = useCallback((control: keyof InputState, active: boolean) => {
    soundManager.unlock();
    engineRef.current?.setInput({ [control]: active });
    setPressedControls((prev) => ({ ...prev, [control]: active }));
  }, []);

  const handleToggleMute = useCallback(() => {
    soundManager.unlock();
    setIsMuted((prev) => {
      const next = !prev;
      soundManager.setMuted(next);
      return next;
    });
  }, []);

  const handleStartOrRestart = useCallback(() => {
    setPressedControls({ left: false, right: false, accelerate: false, brake: false });
    engineRef.current?.startGame();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  return (
    <div className="h-dvh w-full bg-[#0B0F17] text-slate-100 flex flex-col overflow-hidden select-none">
      {/* Top HUD Bar */}
      <header className="shrink-0 w-full border-b border-slate-800/90 bg-[#111723]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          {/* Zone 1: Single-line Brand Title */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white whitespace-nowrap">
              Apex Highway
            </span>
          </div>

          {/* Zone 2: Live Telemetry Metrics */}
          <div className="flex items-center gap-3 sm:gap-5 text-xs sm:text-sm overflow-x-auto no-scrollbar">
            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-slate-400 font-medium">Score</span>
              <span className="font-mono-num font-bold text-white text-sm sm:text-base">
                {stats.score.toLocaleString()}
              </span>
            </div>

            <span className="text-slate-700 hidden sm:inline" aria-hidden="true">/</span>

            <div className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-slate-400 font-medium">Best</span>
              <span className="font-mono-num font-bold text-amber-400 text-sm sm:text-base">
                {stats.highScore.toLocaleString()}
              </span>
            </div>

            <span className="text-slate-700" aria-hidden="true">/</span>

            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-slate-400 font-medium">Speed</span>
              <span className="font-mono-num font-bold text-sky-400 text-sm sm:text-base">
                {stats.speedKmh}
              </span>
              <span className="text-slate-400 text-xs">km/h</span>
            </div>

            <span className="text-slate-700 hidden md:inline" aria-hidden="true">/</span>

            <div className="hidden md:flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-slate-400 font-medium">Time</span>
              <span className="font-mono-num font-bold text-slate-200 text-sm sm:text-base">
                {formatTime(stats.elapsedSeconds)}
              </span>
            </div>

            <span className="text-slate-700" aria-hidden="true">/</span>

            {/* Lives Indicator (Icon + Numeric Text for Accessibility) */}
            <div
              className="flex items-center gap-1.5 whitespace-nowrap"
              aria-label={`Lives remaining: ${stats.lives} of ${stats.maxLives}`}
            >
              <div className="flex items-center gap-0.5">
                {Array.from({ length: stats.maxLives }).map((_, idx) => (
                  <Heart
                    key={idx}
                    className={`w-4 h-4 transition-colors duration-150 ${
                      idx < stats.lives
                        ? 'fill-rose-500 text-rose-500'
                        : 'fill-slate-800 text-slate-700'
                    }`}
                  />
                ))}
              </div>
              <span className="font-mono-num text-xs font-semibold text-slate-300">
                {stats.lives}/{stats.maxLives}
              </span>
            </div>
          </div>

          {/* Zone 3: Audio & Pause Action Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-700/80 bg-[#18202F] text-slate-200 hover:bg-slate-800 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-orange-500 cursor-pointer"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleTogglePause}
              disabled={status !== 'PLAYING' && status !== 'PAUSED'}
              aria-label={status === 'PAUSED' ? 'Resume game' : 'Pause game'}
              className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#18202F] text-xs font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors focus-visible:outline-2 focus-visible:outline-orange-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {status === 'PAUSED' ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">Pause</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Arena Stage */}
      <main className="flex-1 min-h-0 w-full max-w-6xl mx-auto px-3 sm:px-6 py-2 sm:py-4 flex flex-col lg:flex-row items-center justify-center gap-3 lg:gap-8">
        {/* Desktop Left Steering Cluster */}
        <div className="hidden lg:flex flex-col justify-end h-full pb-8 w-44 shrink-0">
          <div className="p-4 rounded-xl bg-[#111723] border border-slate-800/90 space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-400 mb-2">Steering</p>
              <div className="grid grid-cols-2 gap-2">
                <TouchPadButton
                  label="Steer Left"
                  active={pressedControls.left}
                  onPressChange={(active) => handleControlPress('left', active)}
                >
                  <ArrowLeft className="w-6 h-6" />
                </TouchPadButton>
                <TouchPadButton
                  label="Steer Right"
                  active={pressedControls.right}
                  onPressChange={(active) => handleControlPress('right', active)}
                >
                  <ArrowRight className="w-6 h-6" />
                </TouchPadButton>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>Move</span>
                <span className="font-mono-num text-slate-300">WASD / Arrows</span>
              </div>
              <div className="flex justify-between">
                <span>Pause</span>
                <span className="font-mono-num text-slate-300">Space / P</span>
              </div>
            </div>
          </div>
        </div>

        {/* Center Game Viewport */}
        <div
          className="relative flex-1 min-h-0 w-full h-full flex items-center justify-center"
          style={{ containerType: 'size' }}
        >
          <div
            className="relative rounded-xl overflow-hidden border border-slate-700/80 bg-[#0E1522] shadow-2xl"
            style={{
              width: `min(${CANVAS_WIDTH}px, 100cqw, calc(100cqh * ${CANVAS_WIDTH} / ${CANVAS_HEIGHT}))`,
              height: `min(${CANVAS_HEIGHT}px, 100cqh, calc(100cqw * ${CANVAS_HEIGHT} / ${CANVAS_WIDTH}))`,
            }}
          >
            <canvas
              ref={canvasRef}
              className="block w-full h-full touch-none"
              aria-label="Apex Highway racing canvas"
            />

            {/* Nitro Boost Progress Strip (Top Edge Inside Track Frame) */}
            {status === 'PLAYING' && stats.isNitroActive && (
              <div className="absolute top-0 inset-x-0 h-1.5 bg-slate-900/70 pointer-events-none">
                <div
                  className="h-full bg-sky-400 transition-[width] duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, stats.nitroRatio * 100))}%` }}
                />
              </div>
            )}

            {/* Live Compact Nitro & Coins Indicator Inside Top-Left/Right of Canvas on Mobile */}
            {status === 'PLAYING' && (
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none text-xs font-mono-num">
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-950/75 border border-slate-800 text-amber-300">
                  <Coins className="w-3.5 h-3.5" />
                  <span>{stats.coinsCollected}</span>
                </div>
                {stats.isNitroActive && (
                  <div className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-950/85 border border-sky-500/40 text-sky-300 font-semibold">
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    <span>Nitro</span>
                  </div>
                )}
              </div>
            )}

            {/* START SCREEN OVERLAY */}
            {status === 'TITLE_MENU' && (
              <div className="absolute inset-0 bg-slate-950/78 backdrop-blur-[3px] flex flex-col items-center justify-center p-5 sm:p-7">
                <div className="w-full max-w-sm rounded-xl bg-[#141B29] border border-slate-700/80 p-5 sm:p-6 shadow-2xl space-y-5">
                  <div className="space-y-1.5 text-center">
                    <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
                      Apex Highway Racer
                    </h1>
                    <p className="text-sm text-slate-300">
                      Dodge traffic, cones, and barriers at high speed. Collect coins and nitro to climb the leaderboard.
                    </p>
                  </div>

                  {/* Car Livery Selector */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-400 text-center">Select Car Color</p>
                    <div className="grid grid-cols-3 gap-2">
                      {CAR_LIVERIES.map((livery) => {
                        const isSelected = selectedLivery === livery.id;
                        return (
                          <button
                            key={livery.id}
                            type="button"
                            onClick={() => setSelectedLivery(livery.id)}
                            className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                              isSelected
                                ? 'bg-slate-800 border-orange-500 text-white'
                                : 'bg-[#101622] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-sm shrink-0"
                              style={{ backgroundColor: livery.accent }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{livery.name.split(' ')[0]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Rules */}
                  <div className="border-t border-b border-slate-800 py-3 space-y-1.5 text-xs text-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Steer & Speed</span>
                      <span className="font-mono-num text-slate-200">Arrows / WASD / Touch</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">High Score</span>
                      <span className="font-mono-num text-amber-400 font-semibold">
                        {stats.highScore.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartOrRestart}
                    className="w-full py-3 px-6 rounded-lg bg-orange-600 hover:bg-orange-500 active:scale-[0.99] text-white font-semibold text-base transition-all flex items-center justify-center gap-2 shadow-lg shadow-orange-950/50 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Play</span>
                  </button>
                </div>
              </div>
            )}

            {/* PAUSE OVERLAY */}
            {status === 'PAUSED' && (
              <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-[3px] flex flex-col items-center justify-center p-6">
                <div className="w-full max-w-xs rounded-xl bg-[#141B29] border border-slate-700/80 p-6 shadow-2xl space-y-5 text-center">
                  <div className="space-y-1">
                    <h2 className="font-display text-3xl font-bold text-white">Game Paused</h2>
                    <p className="text-sm text-slate-400">
                      Score {stats.score.toLocaleString()} · {formatTime(stats.elapsedSeconds)}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      className="w-full py-2.5 px-5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Resume</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStartOrRestart}
                      className="w-full py-2.5 px-5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Restart</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* GAME OVER OVERLAY */}
            {status === 'GAME_OVER' && (
              <div className="absolute inset-0 bg-slate-950/82 backdrop-blur-[3px] flex flex-col items-center justify-center p-5 sm:p-7">
                <div className="w-full max-w-sm rounded-xl bg-[#141B29] border border-slate-700/80 p-5 sm:p-6 shadow-2xl space-y-5">
                  <div className="text-center space-y-1.5">
                    {stats.isNewHighScore && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                        <Trophy className="w-4 h-4" />
                        <span>New High Score</span>
                      </div>
                    )}
                    <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
                      Game Over
                    </h2>
                    <p className="text-sm text-slate-400">
                      Your run has ended. Ready for another lap?
                    </p>
                  </div>

                  {/* Clean Stats Breakdown */}
                  <div className="grid grid-cols-2 gap-3 border-t border-b border-slate-800 py-4">
                    <div>
                      <div className="text-xs text-slate-400">Final Score</div>
                      <div className="font-mono-num text-xl font-bold text-white">
                        {stats.score.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">High Score</div>
                      <div className="font-mono-num text-xl font-bold text-amber-400">
                        {stats.highScore.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Time Survived</div>
                      <div className="font-mono-num text-base font-semibold text-slate-200">
                        {formatTime(stats.elapsedSeconds)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Coins Collected</div>
                      <div className="font-mono-num text-base font-semibold text-amber-300">
                        {stats.coinsCollected}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartOrRestart}
                    className="w-full py-3 px-6 rounded-lg bg-orange-600 hover:bg-orange-500 active:scale-[0.99] text-white font-semibold text-base transition-all flex items-center justify-center gap-2 shadow-lg shadow-orange-950/50 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Restart</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Right Throttle & Brake Cluster */}
        <div className="hidden lg:flex flex-col justify-end h-full pb-8 w-44 shrink-0">
          <div className="p-4 rounded-xl bg-[#111723] border border-slate-800/90 space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-400 mb-2">Pedals</p>
              <div className="grid grid-cols-2 gap-2">
                <TouchPadButton
                  label="Brake or Reverse"
                  active={pressedControls.brake}
                  variant="brake"
                  onPressChange={(active) => handleControlPress('brake', active)}
                >
                  <ArrowDown className="w-6 h-6" />
                </TouchPadButton>
                <TouchPadButton
                  label="Accelerate"
                  active={pressedControls.accelerate}
                  variant="gas"
                  onPressChange={(active) => handleControlPress('accelerate', active)}
                >
                  <ArrowUp className="w-6 h-6" />
                </TouchPadButton>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>Coins</span>
                <span className="font-mono-num text-amber-300 font-semibold">{stats.coinsCollected}</span>
              </div>
              <div className="flex justify-between">
                <span>Nitro</span>
                <span className="font-mono-num text-sky-400 font-semibold">
                  {stats.isNitroActive ? 'Active' : 'Ready'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Bottom Touch Control Deck */}
        <div className="lg:hidden shrink-0 w-full max-w-md flex items-center justify-between gap-4 pt-1 pb-2">
          {/* Left / Right Steering */}
          <div className="flex items-center gap-2.5">
            <TouchPadButton
              label="Steer Left"
              active={pressedControls.left}
              onPressChange={(active) => handleControlPress('left', active)}
              size="lg"
            >
              <ArrowLeft className="w-6 h-6" />
            </TouchPadButton>
            <TouchPadButton
              label="Steer Right"
              active={pressedControls.right}
              onPressChange={(active) => handleControlPress('right', active)}
              size="lg"
            >
              <ArrowRight className="w-6 h-6" />
            </TouchPadButton>
          </div>

          {/* Brake / Gas Pedals */}
          <div className="flex items-center gap-2.5">
            <TouchPadButton
              label="Brake or Reverse"
              active={pressedControls.brake}
              variant="brake"
              onPressChange={(active) => handleControlPress('brake', active)}
              size="lg"
            >
              <ArrowDown className="w-6 h-6" />
            </TouchPadButton>
            <TouchPadButton
              label="Accelerate"
              active={pressedControls.accelerate}
              variant="gas"
              onPressChange={(active) => handleControlPress('accelerate', active)}
              size="lg"
            >
              <ArrowUp className="w-6 h-6" />
            </TouchPadButton>
          </div>
        </div>
      </main>
    </div>
  );
}

interface TouchPadButtonProps {
  label: string;
  active: boolean;
  variant?: 'neutral' | 'gas' | 'brake';
  size?: 'md' | 'lg';
  onPressChange: (active: boolean) => void;
  children: React.ReactNode;
}

function TouchPadButton({
  label,
  active,
  variant = 'neutral',
  size = 'md',
  onPressChange,
  children,
}: TouchPadButtonProps) {
  const sizeClass = size === 'lg' ? 'h-14 w-16' : 'h-14 w-full';

  const activeStyles =
    variant === 'gas'
      ? 'bg-emerald-600 border-emerald-400 text-white scale-95'
      : variant === 'brake'
      ? 'bg-rose-600 border-rose-400 text-white scale-95'
      : 'bg-orange-600 border-orange-400 text-white scale-95';

  const idleStyles = 'bg-[#18202F] border-slate-700 text-slate-200 hover:bg-slate-800';

  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLButtonElement).setPointerCapture?.(e.pointerId);
        onPressChange(true);
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        onPressChange(false);
      }}
      onPointerCancel={() => onPressChange(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`${sizeClass} rounded-xl border flex items-center justify-center touch-none select-none transition-transform duration-75 cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-500 ${
        active ? activeStyles : idleStyles
      }`}
    >
      {children}
    </button>
  );
}
