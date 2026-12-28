import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Compass,
  Flag,
  Heart,
  Home,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BigControls } from './components/BigControls';
import { ExploreMiniMap } from './components/ExploreMiniMap';
import { GraphicsDrawer } from './components/GraphicsDrawer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RacingEngine } from './game/engine';
import {
  CAR_COLORS,
  DEFAULT_GRAPHICS_SETTINGS,
  type GameMode,
  type GraphicsSettings,
  type HudSnapshot,
  type InputState,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  gameMode: 'explore',
  speedKmh: 0,
  distanceM: 0,
  score: 0,
  bestScore: 0,
  nitro: 100,
  lives: 3,
  maxLives: 3,
  crashCount: 0,
  nearMissCount: 0,
  discoveredCount: 0,
  totalLandmarks: 8,
  exploreMap: null,
  slowMoActive: false,
  slowMoFactor: 0,
  crashFlash: 0,
  timeScale: 1,
  cameraMode: 'chase',
  muted: false,
  lastBonusText: null,
  lastBonusId: 0,
  speedBoostActive: false,
  crashLabel: null,
  paused: false,
  webglUnavailable: false,
  graphics: DEFAULT_GRAPHICS_SETTINGS,
};

const CAMERA_LABEL: Record<HudSnapshot['cameraMode'], string> = {
  chase: 'चेज़',
  close: 'क्लोज़',
  hood: 'हूड',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [selectedColor, setSelectedColor] = useState<number>(CAR_COLORS[0].hex);
  const [fxOpen, setFxOpen] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new RacingEngine(el, setHud);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startGame();
  }, []);

  const handleStartMode = useCallback((mode: GameMode) => {
    engineRef.current?.startGame(mode);
  }, []);

  const handleSwitchMode = useCallback((mode: GameMode) => {
    engineRef.current?.switchMode(mode);
  }, []);

  const handleTeleportHome = useCallback(() => {
    engineRef.current?.teleportHome();
  }, []);

  const handleColorPick = useCallback((hex: number) => {
    setSelectedColor(hex);
    engineRef.current?.setCarColor(hex);
  }, []);

  const handleControl = useCallback((control: keyof InputState, pressed: boolean) => {
    engineRef.current?.setTouchControl(control, pressed);
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleGraphicsChange = useCallback((patch: Partial<GraphicsSettings>) => {
    engineRef.current?.updateGraphics(patch);
  }, []);

  const handleToggleFx = useCallback(() => {
    setFxOpen((prev) => !prev);
  }, []);

  const speedPct = Math.min(100, Math.round((hud.speedKmh / 315) * 100));

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#1a1614]">
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="3D रेसिंग व्यू"
      />

      {/* Fallback if WebGL cannot initialize */}
      {hud.webglUnavailable && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#141720] px-6 text-center text-white">
          <h1 className="font-hindi text-3xl font-extrabold">रफ़्तार 3D</h1>
          <p className="mt-3 max-w-md text-sm text-slate-300">
            इस डिवाइस या ब्राउज़र में 3D ग्राफ़िक्स (WebGL) चालू नहीं है। कृपया हार्डवेयर एक्सेलरेशन सक्षम करें या दूसरा ब्राउज़र आज़माएँ।
          </p>
        </div>
      )}

      {/* Slow-Motion Impact Flash & Cinema Vignette */}
      {hud.crashFlash > 0.01 && (
        <div
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            background: `radial-gradient(circle, rgba(255,215,150,${hud.crashFlash * 0.45}) 0%, rgba(220,38,38,${hud.crashFlash * 0.65}) 100%)`,
          }}
        />
      )}

      {hud.slowMoFactor > 0.05 && (
        <div
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            background: `radial-gradient(ellipse at center, transparent 42%, rgba(8,11,18,${hud.slowMoFactor * 0.72}) 100%)`,
          }}
        />
      )}

      {/* High-Speed Nitro Vignette */}
      {hud.speedBoostActive && hud.phase === 'playing' && (
        <div
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            background:
              'radial-gradient(ellipse at center, transparent 58%, rgba(6,182,212,0.28) 100%)',
          }}
        />
      )}

      {/* Cinematic Top & Bottom Letterbox Bars During Slow-Motion Crash */}
      <div
        className="letterbox-bar pointer-events-none fixed inset-x-0 top-0 z-30 h-14 bg-black/95 sm:h-16"
        style={{
          transform: hud.slowMoActive ? 'translateY(0)' : 'translateY(-100%)',
        }}
      >
        {hud.slowMoActive && (
          <div className="flex h-full items-center justify-center gap-4 px-4">
            <span className="font-hindi text-lg font-extrabold tracking-wide text-amber-400 sm:text-xl">
              {hud.crashLabel || 'स्लो मोशन'}
            </span>
            <span className="font-racing text-base font-bold text-white/90 sm:text-lg">
              {hud.timeScale.toFixed(2)}×
            </span>
          </div>
        )}
      </div>

      <div
        className="letterbox-bar pointer-events-none fixed inset-x-0 bottom-0 z-30 h-10 bg-black/95 sm:h-12"
        style={{
          transform: hud.slowMoActive ? 'translateY(0)' : 'translateY(100%)',
        }}
      />

      {/* Minimal Top HUD Strip during Active Gameplay */}
      {hud.phase === 'playing' && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-3 px-4 pt-3 sm:px-6 sm:pt-4">
          {/* Left: Score/Distance + Circular Compass Mini-Map in Explore Mode */}
          <div className="pointer-events-auto flex flex-col items-start gap-2.5">
            <div className="rounded-xl border border-white/15 bg-[#0b1018]/80 px-4 py-2 text-white">
              <div className="flex items-baseline gap-3">
                <span className="font-racing text-2xl font-bold leading-none text-amber-400 sm:text-3xl">
                  {hud.score.toLocaleString('en-IN')}
                </span>
                <span className="font-hindi text-xs font-semibold text-slate-300">स्कोर</span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-300">
                <span className="font-racing font-semibold text-white">{hud.distanceM}m</span>
                {hud.gameMode === 'explore' ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-hindi text-pink-300">
                      स्थान {hud.discoveredCount}/{hud.totalLandmarks}
                    </span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-hindi">बेस्ट</span>
                    <span className="font-racing font-semibold text-slate-200">
                      {hud.bestScore.toLocaleString('en-IN')}
                    </span>
                  </>
                )}
              </div>
            </div>

            {hud.gameMode === 'explore' && hud.exploreMap && (
              <div className="flex flex-col items-center gap-1">
                <ExploreMiniMap
                  snapshot={hud.exploreMap}
                  mapPreset={hud.graphics.mapPreset}
                />
                <span className="rounded-md bg-[#0b1018]/75 px-2 py-0.5 font-hindi text-[10px] font-medium text-slate-300">
                  ड्रैग = कैमरा घुमाएँ
                </span>
              </div>
            )}
          </div>

          {/* Center: Hearts (Race Mode) OR Quick Explore Mode Actions */}
          {hud.gameMode === 'explore' ? (
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b1018]/80 px-2.5 py-1.5">
              <button
                type="button"
                onClick={handleTeleportHome}
                title="शुरुआती गेट पर वापस जाएँ"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/8 px-2.5 font-hindi text-xs font-bold text-white transition hover:border-amber-300/70 whitespace-nowrap shrink-0"
              >
                <Home className="h-3.5 w-3.5 text-amber-300" />
                <span className="hidden sm:inline">होम</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('race')}
                title="हाईवे रेस मोड"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/8 px-2.5 font-hindi text-xs font-bold text-slate-200 transition hover:border-cyan-300/70 whitespace-nowrap shrink-0"
              >
                <Flag className="h-3.5 w-3.5 text-cyan-300" />
                <span className="hidden sm:inline">रेस</span>
              </button>
            </div>
          ) : (
            <div
              className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0b1018]/80 px-3 py-2"
              aria-label={`जान ${hud.lives} में से ${hud.maxLives}`}
            >
              {Array.from({ length: hud.maxLives }).map((_, i) => (
                <Heart
                  key={i}
                  className={`h-5 w-5 sm:h-6 sm:w-6 ${
                    i < hud.lives
                      ? 'fill-red-500 text-red-400'
                      : 'fill-transparent text-slate-600'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => handleSwitchMode('explore')}
                title="मैप एक्सप्लोर करें"
                className="ml-2 flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2 font-hindi text-[11px] font-bold text-pink-200 transition hover:border-pink-300/70 whitespace-nowrap shrink-0"
              >
                <Compass className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">मैप</span>
              </button>
            </div>
          )}

          {/* Right: Speedometer + Compact Actions */}
          <div className="pointer-events-auto flex items-start gap-2">
            <div className="rounded-xl border border-white/15 bg-[#0b1018]/80 px-3.5 py-2 text-right">
              <div className="flex items-baseline justify-end gap-1.5">
                <span
                  className={`font-racing text-2xl font-bold leading-none sm:text-3xl ${
                    hud.speedBoostActive ? 'text-cyan-300' : 'text-white'
                  }`}
                >
                  {hud.speedKmh}
                </span>
                <span className="font-racing text-[11px] font-bold text-slate-300">KM/H</span>
              </div>
              <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-white/15 sm:w-28">
                <div
                  className={`h-full rounded-full ${
                    hud.speedBoostActive
                      ? 'bg-cyan-400'
                      : hud.speedKmh > 180
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: `${speedPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCycleCamera}
                title={`कैमरा: ${CAMERA_LABEL[hud.cameraMode]}`}
                aria-label="कैमरा बदलें"
                className="flex h-10 items-center gap-1.5 rounded-xl border border-white/20 bg-[#0b1018]/82 px-2.5 text-xs font-semibold text-white transition hover:border-amber-300/70 whitespace-nowrap shrink-0"
              >
                <Camera className="h-4 w-4 text-amber-300" />
                <span className="hidden sm:inline font-hindi">{CAMERA_LABEL[hud.cameraMode]}</span>
              </button>

              <button
                type="button"
                onClick={handleTogglePause}
                title="पॉज़"
                aria-label={hud.paused ? 'जारी रखें' : 'पॉज़ करें'}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#0b1018]/82 text-white transition hover:border-amber-300/70 shrink-0"
              >
                {hud.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                title="साउंड"
                aria-label={hud.muted ? 'आवाज़ चालू करें' : 'आवाज़ बंद करें'}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#0b1018]/82 text-white transition hover:border-amber-300/70 shrink-0"
              >
                {hud.muted ? <VolumeX className="h-4 w-4 text-red-300" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={handleStart}
                title="रीस्टार्ट"
                aria-label="फिर से शुरू करें"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#0b1018]/82 text-white transition hover:border-amber-300/70 shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Near-Miss Bonus Callout */}
      {hud.lastBonusText && hud.phase === 'playing' && !hud.slowMoActive && (
        <div
          key={hud.lastBonusId}
          className="pointer-events-none fixed left-1/2 top-20 z-20 -translate-x-1/2 rounded-lg border border-amber-300/70 bg-[#0b1018]/88 px-4 py-1.5"
        >
          <span className="font-hindi text-base font-extrabold text-amber-300 sm:text-lg">
            {hud.lastBonusText}
          </span>
        </div>
      )}

      {/* Pause Overlay */}
      {hud.paused && hud.phase === 'playing' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 px-4">
          <div className="flex w-full max-w-xs flex-col items-center rounded-2xl border border-white/20 bg-[#0f141e]/95 p-6 text-center shadow-2xl">
            <h2 className="font-hindi text-2xl font-extrabold text-white">गेम रुका है</h2>
            <button
              type="button"
              onClick={handleTogglePause}
              className="arcade-btn mt-5 w-full rounded-xl bg-amber-500 px-6 py-3.5 font-hindi text-lg font-extrabold text-slate-950 shadow-[0_4px_0_#92400e] hover:bg-amber-400"
            >
              जारी रखें
            </button>
            <button
              type="button"
              onClick={handleStart}
              className="arcade-btn mt-3 w-full rounded-xl border border-white/20 bg-white/10 px-6 py-3 font-hindi text-base font-bold text-white hover:bg-white/15"
            >
              फिर से शुरू करें
            </button>
          </div>
        </div>
      )}

      {/* Oversized Arcade Controls (Bottom-Left & Bottom-Right, Center 100% Clear) */}
      {hud.phase === 'playing' && !hud.paused && (
        <BigControls
          nitro={hud.nitro}
          speedBoostActive={hud.speedBoostActive}
          onControl={handleControl}
        />
      )}

      {/* Collapsible Graphics FX Drawer (HDRI Sky, Color Grade, Shifting Shadows, Normal, AO, Blur, Particles) */}
      {hud.phase !== 'gameover' && !hud.slowMoActive && (
        <GraphicsDrawer
          open={fxOpen}
          settings={hud.graphics}
          onToggle={handleToggleFx}
          onChange={handleGraphicsChange}
        />
      )}

      {/* Live 3D Start Screen Overlay */}
      {hud.phase === 'title' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-between px-4 pt-8 pb-20 sm:pt-12 sm:pb-24">
          <div className="pointer-events-auto fixed top-4 right-4 z-30">
            <PWAInstallButton />
          </div>
          <div className="flex flex-col items-center text-center">
            <h1
              className="font-hindi text-5xl font-extrabold tracking-tight text-white sm:text-7xl"
              style={{ textShadow: '0 4px 20px rgba(0,0,0,0.62)' }}
            >
              रफ़्तार <span className="font-racing text-amber-400">3D</span>
            </h1>
            <p
              className="mt-2 font-hindi text-base font-semibold text-amber-50 sm:text-lg"
              style={{ textShadow: '0 2px 12px rgba(0,0,0,0.65)' }}
            >
              {hud.graphics.mapPreset === 'japan'
                ? 'जापान · माउंट फ़ूजी · सकुरा हाईवे'
                : 'आल्प्स बर्फीला · जंबो कंट्रोल्स · स्लो मोशन'}
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-3.5 rounded-2xl border border-white/20 bg-[#0b1018]/86 px-7 py-5 shadow-2xl">
            {/* Map Picker */}
            <div className="flex items-center gap-2.5">
              <span className="font-hindi text-sm font-semibold text-slate-300">मैप</span>
              <div className="flex items-center gap-1 rounded-xl bg-white/8 p-1">
                <button
                  type="button"
                  onClick={() => handleGraphicsChange({ mapPreset: 'japan' })}
                  className={`rounded-lg px-3.5 py-1.5 font-hindi text-xs font-bold transition whitespace-nowrap shrink-0 ${
                    hud.graphics.mapPreset === 'japan'
                      ? 'bg-pink-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  जापान
                </button>
                <button
                  type="button"
                  onClick={() => handleGraphicsChange({ mapPreset: 'alpine' })}
                  className={`rounded-lg px-3.5 py-1.5 font-hindi text-xs font-bold transition whitespace-nowrap shrink-0 ${
                    hud.graphics.mapPreset === 'alpine'
                      ? 'bg-sky-300 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  आल्प्स बर्फ़
                </button>
              </div>
            </div>

            {/* Car Paint Selector */}
            <div className="flex items-center gap-3">
              <span className="font-hindi text-sm font-semibold text-slate-300">कार का रंग</span>
              <div className="flex items-center gap-2">
                {CAR_COLORS.map((c) => {
                  const active = selectedColor === c.hex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleColorPick(c.hex)}
                      aria-label={c.label}
                      title={c.label}
                      className={`h-9 w-9 rounded-full border-2 transition ${
                        active
                          ? 'scale-110 border-white ring-2 ring-amber-400'
                          : 'border-white/30 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c.css }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handleStartMode('explore')}
                className="arcade-btn flex min-w-[14.5rem] items-center justify-center gap-2.5 rounded-3xl border-[3px] border-pink-200 bg-pink-500 px-8 py-4 font-hindi text-2xl font-extrabold text-white shadow-[0_7px_0_#9d174d,0_14px_30px_rgba(236,72,153,0.4)] hover:bg-pink-400"
              >
                <Compass className="h-7 w-7" />
                एक्सप्लोर करें
              </button>

              <button
                type="button"
                onClick={() => handleStartMode('race')}
                className="arcade-btn flex min-w-[12rem] items-center justify-center gap-2 rounded-3xl border-[3px] border-amber-200 bg-amber-500 px-7 py-4 font-hindi text-2xl font-extrabold text-slate-950 shadow-[0_7px_0_#92400e,0_14px_30px_rgba(245,158,11,0.35)] hover:bg-amber-400"
              >
                <Play className="h-6 w-6 fill-slate-950" />
                रेस मोड
              </button>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="font-hindi">कीबोर्ड: ← → ↑ ↓ · Space</span>
              {hud.bestScore > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-hindi">
                    बेस्ट <strong className="font-racing text-amber-300">{hud.bestScore.toLocaleString('en-IN')}</strong>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Game Over Summary Overlay */}
      {hud.phase === 'gameover' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/58 px-4">
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-white/20 bg-[#0d121c]/95 p-7 text-center shadow-2xl">
            <h2 className="font-hindi text-3xl font-extrabold text-white">रेस समाप्त!</h2>
            <p className="mt-1 font-hindi text-sm font-medium text-amber-300">
              स्लो मोशन वाइपआउट
            </p>

            <div className="mt-6 grid w-full grid-cols-2 gap-3 border-y border-white/10 py-4 text-left">
              <div>
                <div className="font-hindi text-xs text-slate-400">कुल स्कोर</div>
                <div className="font-racing text-2xl font-bold text-amber-400">
                  {hud.score.toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <div className="font-hindi text-xs text-slate-400">बेस्ट स्कोर</div>
                <div className="font-racing text-2xl font-bold text-white">
                  {hud.bestScore.toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <div className="font-hindi text-xs text-slate-400">दूरी</div>
                <div className="font-racing text-xl font-bold text-slate-100">
                  {hud.distanceM}m
                </div>
              </div>
              <div>
                <div className="font-hindi text-xs text-slate-400">नियर मिस</div>
                <div className="font-racing text-xl font-bold text-emerald-400">
                  {hud.nearMissCount}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleStart}
              className="arcade-btn mt-6 flex w-full items-center justify-center gap-2.5 rounded-3xl border-[3px] border-amber-200 bg-amber-500 px-8 py-5 font-hindi text-2xl font-extrabold text-slate-950 shadow-[0_7px_0_#92400e] hover:bg-amber-400"
            >
              <RotateCcw className="h-7 w-7 stroke-[2.6]" />
              फिर से खेलें
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
