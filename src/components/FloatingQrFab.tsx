import { useCallback, useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { QrFabPosition } from '../types/warehouse';

interface FloatingQrFabProps {
  position: QrFabPosition;
  armed?: boolean;
  onPositionChange: (next: QrFabPosition) => void;
  onScan: () => void;
}

const FAB_SIZE = 56;
const MARGIN_X = 12;
const MARGIN_TOP = 68;
const MARGIN_BOTTOM = 72;
const DRAG_THRESHOLD_PX = 8;

function clampRatio(val: number): number {
  if (!Number.isFinite(val)) return 0.5;
  return Math.max(0, Math.min(1, val));
}

function getBounds() {
  if (typeof window === 'undefined') {
    return { minX: MARGIN_X, maxX: 300, minY: MARGIN_TOP, maxY: 500 };
  }
  const minX = MARGIN_X;
  const maxX = Math.max(minX, window.innerWidth - FAB_SIZE - MARGIN_X);
  const minY = MARGIN_TOP;
  const maxY = Math.max(minY, window.innerHeight - FAB_SIZE - MARGIN_BOTTOM);
  return { minX, maxX, minY, maxY };
}

function ratioToPixels(ratio: QrFabPosition): { left: number; top: number } {
  const { minX, maxX, minY, maxY } = getBounds();
  const x = clampRatio(ratio.x);
  const y = clampRatio(ratio.y);
  return {
    left: Math.round(minX + x * (maxX - minX)),
    top: Math.round(minY + y * (maxY - minY)),
  };
}

function pixelsToRatio(left: number, top: number): QrFabPosition {
  const { minX, maxX, minY, maxY } = getBounds();
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  return {
    x: spanX > 0 ? Number(clampRatio((left - minX) / spanX).toFixed(4)) : 1,
    y: spanY > 0 ? Number(clampRatio((top - minY) / spanY).toFixed(4)) : 0.78,
  };
}

export function FloatingQrFab({
  position,
  armed = false,
  onPositionChange,
  onScan,
}: FloatingQrFabProps) {
  const [coords, setCoords] = useState<{ left: number; top: number }>(() =>
    ratioToPixels(position)
  );
  const [isDragging, setIsDragging] = useState(false);

  const draggingRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startLeft: number;
    startTop: number;
    moved: boolean;
    captured: boolean;
  } | null>(null);

  const suppressNextClickUntilRef = useRef(0);
  const coordsRef = useRef(coords);
  coordsRef.current = coords;

  useEffect(() => {
    if (draggingRef.current) return;
    setCoords(ratioToPixels(position));
  }, [position.x, position.y]);

  useEffect(() => {
    const handleResize = () => {
      if (draggingRef.current) return;
      setCoords(ratioToPixels(position));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [position]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    draggingRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: coordsRef.current.left,
      startTop: coordsRef.current.top,
      moved: false,
      captured: false,
    };
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = draggingRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setIsDragging(true);
      if (!drag.captured) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.captured = true;
        } catch {
          // ignore if pointer capture is unavailable
        }
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
    }

    if (!drag.moved) return;

    const { minX, maxX, minY, maxY } = getBounds();
    const nextLeft = Math.max(minX, Math.min(maxX, Math.round(drag.startLeft + dx)));
    const nextTop = Math.max(minY, Math.min(maxY, Math.round(drag.startTop + dy)));
    setCoords({ left: nextLeft, top: nextTop });
  }, []);

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const drag = draggingRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      draggingRef.current = null;
      setIsDragging(false);

      if (drag.captured && e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (drag.moved) {
        suppressNextClickUntilRef.current = performance.now() + 450;
        const nextRatio = pixelsToRatio(coordsRef.current.left, coordsRef.current.top);
        onPositionChange(nextRatio);
      }
    },
    [onPositionChange]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (performance.now() < suppressNextClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      onScan();
    },
    [onScan]
  );

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onClick={handleClick}
      style={{
        transform: `translate3d(${coords.left}px, ${coords.top}px, 0)`,
      }}
      aria-label={
        armed
          ? 'Escáner QR activo (toca para desactivar)'
          : 'Activar escáner QR (toca para escanear o arrastra para mover)'
      }
      aria-pressed={armed}
      title={armed ? 'Escáner activo · Toca para cancelar' : 'Activar escáner QR · Arrastra para mover'}
      className={`fixed left-0 top-0 z-40 w-14 h-14 rounded-2xl text-white shadow-xl border flex flex-col items-center justify-center gap-0.5 touch-none select-none cursor-grab active:cursor-grabbing transition-all duration-150 focus:outline-none focus-visible:ring-2 ${
        armed
          ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-300 shadow-emerald-950/35 ring-4 ring-emerald-400/40 focus-visible:ring-emerald-300'
          : 'bg-blue-700 hover:bg-blue-800 border-blue-500/40 shadow-blue-950/30 focus-visible:ring-blue-400'
      } ${isDragging ? 'scale-110 ring-4 ring-blue-500/30' : ''}`}
    >
      <ScanLine className={`w-5 h-5 ${armed ? 'animate-pulse' : ''}`} />
      <span className="text-[10px] font-bold tracking-tight leading-none">
        {armed ? 'ON' : 'QR'}
      </span>
    </button>
  );
}
