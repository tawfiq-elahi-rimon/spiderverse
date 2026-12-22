import { Pause } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface MobileTouchControlsProps {
  onMoveAxis: (x: number, z: number) => void;
  onCameraDelta: (dx: number, dy: number) => void;
  onTouchAction: (
    action:
      | 'swingStart'
      | 'swingEnd'
      | 'jump'
      | 'sprintStart'
      | 'sprintEnd'
      | 'diveStart'
      | 'diveEnd'
      | 'stopStart'
      | 'stopEnd'
      | 'attack'
      | 'webShot',
  ) => void;
  onPause: () => void;
  swinging: boolean;
}

export function MobileTouchControls({
  onMoveAxis,
  onCameraDelta,
  onTouchAction,
  onPause,
  swinging,
}: MobileTouchControlsProps) {
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef({ x: 0, y: 0 });
  const camPointerId = useRef<number | null>(null);
  const camLast = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const checkTouch = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const touchCapable = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      const narrow = window.innerWidth <= 900;
      setIsTouchDevice(coarse || (touchCapable && narrow));
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  if (!isTouchDevice) return null;

  const maxRadius = 40;

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none select-none touch-none"
      data-testid="mobile-touch-controls"
    >
      {/* Right-side invisible touch-drag 360° camera rotation surface */}
      <div
        className="pointer-events-auto absolute top-16 right-0 bottom-44 left-[44%]"
        onPointerDown={(e) => {
          if (camPointerId.current !== null) return;
          camPointerId.current = e.pointerId;
          camLast.current = { x: e.clientX, y: e.clientY };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (camPointerId.current !== e.pointerId) return;
          const dx = e.clientX - camLast.current.x;
          const dy = e.clientY - camLast.current.y;
          camLast.current = { x: e.clientX, y: e.clientY };
          onCameraDelta(dx, dy);
        }}
        onPointerUp={(e) => {
          if (camPointerId.current !== e.pointerId) return;
          camPointerId.current = null;
        }}
        onPointerCancel={(e) => {
          if (camPointerId.current !== e.pointerId) return;
          camPointerId.current = null;
        }}
      />

      {/* Left-side Virtual Movement Joystick */}
      <div
        className="pointer-events-auto absolute bottom-7 left-5 w-28 h-28 rounded-full bg-[#0e1326]/75 border-2 border-white/25 flex items-center justify-center shadow-xl"
        onPointerDown={(e) => {
          joyPointerId.current = e.pointerId;
          const rect = e.currentTarget.getBoundingClientRect();
          joyCenter.current = {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (joyPointerId.current !== e.pointerId) return;
          const rawX = e.clientX - joyCenter.current.x;
          const rawY = e.clientY - joyCenter.current.y;
          const dist = Math.hypot(rawX, rawY);
          const scale = dist > maxRadius ? maxRadius / dist : 1;
          const nx = rawX * scale;
          const ny = rawY * scale;
          setKnobOffset({ x: nx, y: ny });
          onMoveAxis(nx / maxRadius, -ny / maxRadius);
        }}
        onPointerUp={(e) => {
          if (joyPointerId.current !== e.pointerId) return;
          joyPointerId.current = null;
          setKnobOffset({ x: 0, y: 0 });
          onMoveAxis(0, 0);
        }}
        onPointerCancel={(e) => {
          if (joyPointerId.current !== e.pointerId) return;
          joyPointerId.current = null;
          setKnobOffset({ x: 0, y: 0 });
          onMoveAxis(0, 0);
        }}
      >
        <div
          style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
          className="w-11 h-11 rounded-full bg-[#e62432] border-2 border-white/80 shadow-md"
        />
      </div>

      {/* Right-side Action Buttons: STOP, SPRINT, DIVE, PAUSE, JUMP, SWING */}
      <div className="pointer-events-auto absolute bottom-6 right-4 flex flex-col items-end gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('stopStart');
            }}
            onPointerUp={() => onTouchAction('stopEnd')}
            onPointerLeave={() => onTouchAction('stopEnd')}
            className="w-13 h-13 rounded-full bg-[#b91c1c]/92 border border-amber-300/80 text-white text-[10px] font-black tracking-wider active:scale-95"
          >
            STOP
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('sprintStart');
            }}
            onPointerUp={() => onTouchAction('sprintEnd')}
            onPointerLeave={() => onTouchAction('sprintEnd')}
            className="w-13 h-13 rounded-full bg-[#131a30]/90 border border-white/30 text-white text-[10px] font-black tracking-wider active:scale-95"
          >
            SPRINT
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('diveStart');
            }}
            onPointerUp={() => onTouchAction('diveEnd')}
            onPointerLeave={() => onTouchAction('diveEnd')}
            className="w-13 h-13 rounded-full bg-[#131a30]/90 border border-amber-300/45 text-amber-200 text-[10px] font-black tracking-wider active:scale-95"
          >
            DIVE
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause Game"
            className="w-11 h-11 rounded-full bg-[#131a30]/90 border border-white/25 text-white flex items-center justify-center active:scale-95"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('attack');
            }}
            className="w-13 h-13 rounded-full bg-amber-600/92 border border-amber-200/80 text-white text-[10px] font-black tracking-wider active:scale-95"
          >
            ATK
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('webShot');
            }}
            className="w-13 h-13 rounded-full bg-sky-500/92 border border-white/80 text-white text-[10px] font-black tracking-wider active:scale-95"
          >
            WEB
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('jump');
            }}
            className="w-15 h-15 rounded-full bg-[#1c4ed8]/92 border-2 border-sky-200/75 text-white text-xs font-black tracking-wider shadow-lg active:scale-95"
          >
            JUMP
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTouchAction('swingStart');
            }}
            onPointerUp={() => onTouchAction('swingEnd')}
            onPointerLeave={() => onTouchAction('swingEnd')}
            className={`w-18 h-18 rounded-full border-2 text-xs font-black tracking-wider shadow-xl active:scale-95 ${
              swinging
                ? 'bg-[#ff2e44] border-white text-white'
                : 'bg-[#d61f2c]/95 border-[#ffd166] text-white'
            }`}
          >
            SWING
          </button>
        </div>
      </div>
    </div>
  );
}
