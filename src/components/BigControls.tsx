import { useCallback, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Flame, Gauge, Octagon } from 'lucide-react';
import type { InputState } from '../game/types';

interface BigControlsProps {
  nitro: number;
  speedBoostActive: boolean;
  onControl: (control: keyof InputState, pressed: boolean) => void;
}

export function BigControls({ nitro, speedBoostActive, onControl }: BigControlsProps) {
  const [pressed, setPressed] = useState<Record<keyof InputState, boolean>>({
    left: false,
    right: false,
    gas: false,
    brake: false,
    nitro: false,
  });

  const handleDown = useCallback(
    (control: keyof InputState) => (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture isn't supported
      }
      setPressed((prev) => (prev[control] ? prev : { ...prev, [control]: true }));
      onControl(control, true);
    },
    [onControl]
  );

  const handleUp = useCallback(
    (control: keyof InputState) => (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setPressed((prev) => (!prev[control] ? prev : { ...prev, [control]: false }));
      onControl(control, false);
    },
    [onControl]
  );

  const nitroReady = nitro > 8;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-3 pb-3 sm:px-6 sm:pb-6"
      aria-label="गेम कंट्रोल्स"
    >
      {/* Left Cluster: JUMBO Steering Pads */}
      <div className="pointer-events-auto flex items-end gap-3 sm:gap-4">
        <button
          type="button"
          aria-label="बायाँ मोड़ें"
          onPointerDown={handleDown('left')}
          onPointerUp={handleUp('left')}
          onPointerCancel={handleUp('left')}
          onPointerLeave={handleUp('left')}
          onContextMenu={(e) => e.preventDefault()}
          className={`arcade-btn flex h-28 w-28 flex-col items-center justify-center rounded-3xl border-[3px] text-white sm:h-36 sm:w-36 md:h-44 md:w-44 ${
            pressed.left
              ? 'arcade-btn-active border-amber-300 bg-amber-500/95 shadow-[0_2px_0_#78350f]'
              : 'border-white/35 bg-[#0d111a]/86 shadow-[0_8px_0_#05070c,0_14px_28px_rgba(0,0,0,0.5)] hover:border-amber-300/80'
          }`}
        >
          <ChevronLeft className="h-14 w-14 stroke-[3.2] sm:h-20 sm:w-20 md:h-24 md:w-24" />
          <span className="font-hindi -mt-1.5 text-base font-extrabold tracking-wide sm:text-xl md:text-2xl">
            बायाँ
          </span>
        </button>

        <button
          type="button"
          aria-label="दायाँ मोड़ें"
          onPointerDown={handleDown('right')}
          onPointerUp={handleUp('right')}
          onPointerCancel={handleUp('right')}
          onPointerLeave={handleUp('right')}
          onContextMenu={(e) => e.preventDefault()}
          className={`arcade-btn flex h-28 w-28 flex-col items-center justify-center rounded-3xl border-[3px] text-white sm:h-36 sm:w-36 md:h-44 md:w-44 ${
            pressed.right
              ? 'arcade-btn-active border-amber-300 bg-amber-500/95 shadow-[0_2px_0_#78350f]'
              : 'border-white/35 bg-[#0d111a]/86 shadow-[0_8px_0_#05070c,0_14px_28px_rgba(0,0,0,0.5)] hover:border-amber-300/80'
          }`}
        >
          <ChevronRight className="h-14 w-14 stroke-[3.2] sm:h-20 sm:w-20 md:h-24 md:w-24" />
          <span className="font-hindi -mt-1.5 text-base font-extrabold tracking-wide sm:text-xl md:text-2xl">
            दायाँ
          </span>
        </button>
      </div>

      {/* Right Cluster: JUMBO Nitro + Brake + Extra-Large Gas Pedals */}
      <div className="pointer-events-auto flex flex-col items-end gap-3 sm:gap-4">
        {/* Jumbo Wide Nitro Button with integrated energy fill */}
        <button
          type="button"
          aria-label="नाइट्रो बूस्ट"
          onPointerDown={handleDown('nitro')}
          onPointerUp={handleUp('nitro')}
          onPointerCancel={handleUp('nitro')}
          onPointerLeave={handleUp('nitro')}
          onContextMenu={(e) => e.preventDefault()}
          className={`arcade-btn relative flex h-16 w-[15.25rem] items-center justify-between overflow-hidden rounded-3xl border-[3px] px-6 text-white sm:h-20 sm:w-[19.5rem] md:h-24 md:w-[22.5rem] ${
            pressed.nitro || speedBoostActive
              ? 'arcade-btn-active border-cyan-200 bg-cyan-500 shadow-[0_2px_0_#0e7490]'
              : nitroReady
                ? 'border-cyan-400/80 bg-[#0c1a26]/90 shadow-[0_7px_0_#06212f,0_12px_26px_rgba(0,0,0,0.45)] hover:border-cyan-300'
                : 'border-white/20 bg-[#0d111a]/78 opacity-60 shadow-[0_5px_0_#05070c]'
          }`}
        >
          <div
            className="pointer-events-none absolute inset-y-0 left-0 bg-cyan-400/38"
            style={{ width: `${nitro}%` }}
          />
          <span className="relative z-10 flex items-center gap-2.5 font-hindi text-xl font-extrabold tracking-wide sm:text-2xl md:text-3xl">
            <Flame className="h-7 w-7 fill-cyan-300 text-cyan-100 sm:h-8 sm:w-8 md:h-9 md:w-9" />
            नाइट्रो
          </span>
          <span className="font-racing relative z-10 text-xl font-bold text-cyan-100 sm:text-2xl md:text-3xl">
            {nitro}%
          </span>
        </button>

        {/* Jumbo Brake & Race/Gas Pedals */}
        <div className="flex items-end gap-3 sm:gap-4">
          <button
            type="button"
            aria-label="ब्रेक लगाएँ"
            onPointerDown={handleDown('brake')}
            onPointerUp={handleUp('brake')}
            onPointerCancel={handleUp('brake')}
            onPointerLeave={handleUp('brake')}
            onContextMenu={(e) => e.preventDefault()}
            className={`arcade-btn flex h-28 w-28 flex-col items-center justify-center rounded-3xl border-[3px] text-white sm:h-36 sm:w-36 md:h-40 md:w-40 ${
              pressed.brake
                ? 'arcade-btn-active border-red-200 bg-red-600 shadow-[0_2px_0_#7f1d1d]'
                : 'border-red-400/75 bg-[#2a0f12]/90 shadow-[0_8px_0_#450a0a,0_14px_28px_rgba(0,0,0,0.5)] hover:border-red-300'
            }`}
          >
            <Octagon className="h-11 w-11 stroke-[2.8] text-red-200 sm:h-14 sm:w-14 md:h-16 md:w-16" />
            <span className="font-hindi mt-1 text-lg font-extrabold tracking-wide sm:text-2xl">
              ब्रेक
            </span>
          </button>

          <button
            type="button"
            aria-label="रेस दबाएँ"
            onPointerDown={handleDown('gas')}
            onPointerUp={handleUp('gas')}
            onPointerCancel={handleUp('gas')}
            onPointerLeave={handleUp('gas')}
            onContextMenu={(e) => e.preventDefault()}
            className={`arcade-btn flex h-32 w-32 flex-col items-center justify-center rounded-3xl border-[3px] text-white sm:h-40 sm:w-40 md:h-48 md:w-48 ${
              pressed.gas
                ? 'arcade-btn-active border-emerald-200 bg-emerald-500 shadow-[0_2px_0_#064e3b]'
                : 'border-emerald-400/80 bg-[#0c261b]/90 shadow-[0_8px_0_#022c22,0_16px_30px_rgba(0,0,0,0.52)] hover:border-emerald-300'
            }`}
          >
            <Gauge className="h-12 w-12 stroke-[2.8] text-emerald-200 sm:h-16 sm:w-16 md:h-20 md:w-20" />
            <span className="font-hindi mt-1 text-xl font-extrabold tracking-wide sm:text-2xl md:text-3xl">
              रेस
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
