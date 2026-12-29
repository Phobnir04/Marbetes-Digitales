import { useState } from 'react';

const AMBIENT_BG_SRC = '/src/assets/images/warehouse_ambient_bg_1798556536429.jpg';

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
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none print:hidden"
    >
      {/* Fallback architectural gradient base */}
      <div className="absolute inset-0 ambient-canvas-base" />

      {/* Full-bleed warehouse photography */}
      {!imageFailed && (
        <img
          src={AMBIENT_BG_SRC}
          alt=""
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onError={() => setImageFailed(true)}
          className={`w-full h-full object-cover object-center transition-opacity duration-700 ${
            emphasis === 'auth'
              ? 'opacity-[0.58] scale-[1.02] saturate-[0.82]'
              : 'opacity-[0.26] scale-[1.01] saturate-[0.75]'
          }`}
        />
      )}

      {/* Soft optical veil keeping foreground WCAG AA legible */}
      <div
        className={
          emphasis === 'auth'
            ? 'absolute inset-0 bg-gradient-to-b from-slate-100/72 via-slate-50/58 to-slate-200/78'
            : 'absolute inset-0 bg-gradient-to-b from-slate-50/86 via-[#f3f6fa]/84 to-[#e9eff6]/88'
        }
      />

      {/* Ambient skylight glows (cool daylight, zero neon) */}
      <div className="ambient-light-orb ambient-light-orb-primary" />
      <div className="ambient-light-orb ambient-light-orb-secondary" />
    </div>
  );
}
