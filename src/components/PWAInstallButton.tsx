import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="flex h-9 items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-emerald-500/20 px-3 font-hindi text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/35 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span>इंस्टॉल करें</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 px-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#0d121c] p-5 text-left text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h3 className="font-hindi text-base font-bold text-amber-300">ऐप इंस्टॉल करें</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="बंद करें"
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 font-hindi text-xs leading-relaxed text-slate-200">
              {isIOS ? (
                <p>
                  <strong className="text-white">iPhone / iPad (Safari):</strong> नीचे{' '}
                  <strong className="text-amber-300">Share</strong> बटन दबाएँ →{' '}
                  <strong className="text-amber-300">Add to Home Screen</strong> चुनें।
                </p>
              ) : (
                <>
                  <p>
                    <strong className="text-white">Android (Chrome):</strong> ब्राउज़र के ऊपर{' '}
                    <strong className="text-amber-300">⋮ Menu</strong> दबाएँ →{' '}
                    <strong className="text-amber-300">Install app / Add to Home screen</strong> चुनें।
                  </p>
                  <p>
                    <strong className="text-white">Desktop (Chrome / Edge):</strong> एड्रेस बार के दायीं ओर{' '}
                    <strong className="text-amber-300">Install</strong> आइकन पर क्लिक करें।
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-amber-500 py-2 font-hindi text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              ठीक है
            </button>
          </div>
        </div>
      )}
    </>
  );
}
