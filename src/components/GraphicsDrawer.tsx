import { ChevronDown, SlidersHorizontal, Sun } from 'lucide-react';
import type {
  ColorGradePreset,
  GraphicsSettings,
  MapPreset,
  SkyPreset,
} from '../game/types';

interface GraphicsDrawerProps {
  open: boolean;
  settings: GraphicsSettings;
  onToggle: () => void;
  onChange: (patch: Partial<GraphicsSettings>) => void;
}

const MAP_OPTIONS: Array<{ id: MapPreset; label: string }> = [
  { id: 'japan', label: 'जापान (सकुरा)' },
  { id: 'alpine', label: 'आल्प्स (बर्फ़)' },
];

const SKY_OPTIONS: Array<{ id: SkyPreset; label: string }> = [
  { id: 'sunset', label: 'संध्या' },
  { id: 'dawn', label: 'सुबह' },
  { id: 'day', label: 'दोपहर' },
  { id: 'night', label: 'रात' },
];

const GRADE_OPTIONS: Array<{ id: ColorGradePreset; label: string }> = [
  { id: 'cinema', label: 'सिनेमा' },
  { id: 'sunset', label: 'वॉर्म' },
  { id: 'vintage', label: 'विंटेज' },
  { id: 'cool', label: 'कूल' },
  { id: 'natural', label: 'नैचुरल' },
];

export function GraphicsDrawer({
  open,
  settings,
  onToggle,
  onChange,
}: GraphicsDrawerProps) {
  if (!open) {
    return (
      <div className="pointer-events-auto fixed bottom-4 left-1/2 z-30 -translate-x-1/2">
        <button
          type="button"
          onClick={onToggle}
          aria-label="ग्राफ़िक्स सेटिंग खोलें"
          className="flex h-10 items-center gap-2 rounded-xl border border-white/25 bg-[#0c111a]/88 px-4 text-xs font-bold text-slate-100 shadow-lg transition hover:border-amber-300/75 whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="h-4 w-4 text-amber-300" />
          <span className="font-hindi">ग्राफ़िक्स FX</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-white/25 bg-[#0b1018]/94 p-4 text-white shadow-2xl"
      role="region"
      aria-label="ग्राफ़िक्स FX सेटिंग्स"
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-amber-300" />
          <span className="font-hindi text-sm font-bold text-white">ग्राफ़िक्स FX</span>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-label="बंद करें"
          className="flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/15 whitespace-nowrap shrink-0"
        >
          <ChevronDown className="h-4 w-4" />
          <span className="font-hindi">छुपाएँ</span>
        </button>
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {/* Map Preset Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-hindi text-xs font-semibold text-slate-300">मैप</span>
          <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
            {MAP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ mapPreset: opt.id })}
                className={`rounded-md px-3 py-1 font-hindi text-xs font-bold transition whitespace-nowrap shrink-0 ${
                  settings.mapPreset === opt.id
                    ? opt.id === 'japan'
                      ? 'bg-pink-400 text-slate-950'
                      : 'bg-sky-300 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* HDRI Sky Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-hindi text-xs font-semibold text-slate-300">HDRI स्काई</span>
          <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
            {SKY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ skyPreset: opt.id })}
                className={`rounded-md px-2.5 py-1 font-hindi text-xs font-bold transition whitespace-nowrap shrink-0 ${
                  settings.skyPreset === opt.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Color Grade Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-hindi text-xs font-semibold text-slate-300">कलर ग्रेड</span>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white/5 p-1">
            {GRADE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ colorGrade: opt.id })}
                className={`rounded-md px-2.5 py-1 font-hindi text-xs font-bold transition whitespace-nowrap shrink-0 ${
                  settings.colorGrade === opt.id
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Shift Shadows Sun Angle + Quick FX Toggles */}
        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="flex items-center gap-1 font-hindi font-semibold">
                <Sun className="h-3.5 w-3.5 text-amber-300" />
                शिफ्ट शैडो
              </span>
              <span className="font-racing text-[11px] text-amber-300">
                {Math.round(settings.sunAngle * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.95}
              step={0.01}
              value={settings.sunAngle}
              onChange={(e) =>
                onChange({ shiftShadows: false, sunAngle: Number(e.target.value) })
              }
              className="h-2 w-full cursor-pointer accent-amber-400"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="font-hindi font-semibold">नॉर्मल मैप</span>
              <span className="font-racing text-[11px] text-slate-200">
                {settings.normalDetail.toFixed(1)}×
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.6}
              step={0.1}
              value={settings.normalDetail}
              onChange={(e) => onChange({ normalDetail: Number(e.target.value) })}
              className="h-2 w-full cursor-pointer accent-cyan-400"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="font-hindi font-semibold">AO गहराई</span>
              <span className="font-racing text-[11px] text-slate-200">
                {Math.round(settings.aoIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={settings.aoIntensity}
              onChange={(e) => onChange({ aoIntensity: Number(e.target.value) })}
              className="h-2 w-full cursor-pointer accent-emerald-400"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2">
            <button
              type="button"
              onClick={() => onChange({ snow: !settings.snow })}
              className={`flex-1 rounded-lg border px-2 py-1.5 font-hindi text-[11px] font-bold transition whitespace-nowrap ${
                settings.snow
                  ? 'border-sky-200 bg-sky-400/28 text-sky-100'
                  : 'border-white/15 bg-white/5 text-slate-400'
              }`}
            >
              बर्फ़
            </button>
            <button
              type="button"
              onClick={() => onChange({ shiftShadows: !settings.shiftShadows })}
              className={`flex-1 rounded-lg border px-2 py-1.5 font-hindi text-[11px] font-bold transition whitespace-nowrap ${
                settings.shiftShadows
                  ? 'border-amber-300 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-white/5 text-slate-400'
              }`}
            >
              सन
            </button>
            <button
              type="button"
              onClick={() => onChange({ motionBlur: !settings.motionBlur })}
              className={`flex-1 rounded-lg border px-2 py-1.5 font-hindi text-[11px] font-bold transition whitespace-nowrap ${
                settings.motionBlur
                  ? 'border-cyan-300 bg-cyan-500/25 text-cyan-200'
                  : 'border-white/15 bg-white/5 text-slate-400'
              }`}
            >
              ब्लर
            </button>
            <button
              type="button"
              onClick={() => onChange({ particles: !settings.particles })}
              className={`flex-1 rounded-lg border px-2 py-1.5 font-hindi text-[11px] font-bold transition whitespace-nowrap ${
                settings.particles
                  ? 'border-emerald-300 bg-emerald-500/25 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-400'
              }`}
            >
              कण
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
