import { useState } from 'react';
import ambientBgImg from '../../assets/images/warehouse_ambient_bg_1798556536429.jpg';

interface AmbientWarehouseBackdropProps {
  /** Extra dimming veil for high-contrast focus screens such as Login */
  emphasis?: 'workspace' | 'auth';
}

export function AmbientWarehouseBackdrop({
  emphasis = 'workspace',
}: AmbientWarehouseBackdropProps) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none print:hidden"
    >
      {/* Fallback architectural gradient base */}
      <div className="absolute inset-0 ambient-canvas-base" />

      {/* Full-bleed warehouse photography (bundled for offline/APK reliability) */}
      {!imageFailed && (
        <img
          src={ambientBgImg}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setImageFailed(true)}
          className={`w-full h-full object-cover object-center transition-opacity duration-700 ${
            emphasis === 'auth'
              ? 'opacity-[0.64] sm:opacity-[0.58] scale-[1.02] saturate-[0.86]'
              : 'opacity-[0.34] sm:opacity-[0.28] scale-[1.01] saturate-[0.82]'
          }`}
        />
      )}

      {/* Soft optical veil keeping foreground WCAG AA legible */}
      <div
        className={
          emphasis === 'auth'
            ? 'absolute inset-0 bg-gradient-to-b from-slate-100/66 via-slate-50/52 to-slate-200/72'
            : 'absolute inset-0 bg-gradient-to-b from-slate-50/80 via-[#f3f6fa]/78 to-[#e7eef6]/84'
        }
      />

      {/* Ambient skylight glows (cool daylight, sized properly for mobile + desktop) */}
      <div className="ambient-light-orb ambient-light-orb-primary" />
      <div className="ambient-light-orb ambient-light-orb-secondary" />
    </div>
  );
}
