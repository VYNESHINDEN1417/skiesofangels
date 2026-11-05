import { useRef } from "react";
import { runtime } from "../runtime";
import { ORBIT, orbitDrag } from "../sim/orbit";

/**
 * Empty screen area behind the HUD: swipe to orbit the chase camera around
 * the aircraft, double tap to return to the default view. Only pointers that
 * land here are used, so pedals, throttle and guns keep working mid-swipe.
 */
export function OrbitPad() {
  const active = useRef<{ id: number; x: number; y: number; moved: number } | null>(null);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });

  return (
    <div
      aria-hidden
      data-orbit-pad
      className="absolute inset-0 touch-none"
      onPointerDown={(e) => {
        if (active.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        active.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
      }}
      onPointerMove={(e) => {
        const a = active.current;
        if (!a || a.id !== e.pointerId) return;
        const dx = e.clientX - a.x;
        const dy = e.clientY - a.y;
        a.x = e.clientX;
        a.y = e.clientY;
        a.moved += Math.abs(dx) + Math.abs(dy);
        const next = orbitDrag(runtime.orbit, dx, dy);
        runtime.orbit.yaw = next.yaw;
        runtime.orbit.pitch = next.pitch;
      }}
      onPointerUp={(e) => {
        const a = active.current;
        if (!a || a.id !== e.pointerId) return;
        active.current = null;
        if (a.moved > ORBIT.tapSlopPx) return;
        const now = performance.now();
        const prev = lastTap.current;
        const near = Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40;
        if (now - prev.t < ORBIT.doubleTapMs && near) {
          runtime.orbit.yaw = 0;
          runtime.orbit.pitch = 0;
          lastTap.current = { t: 0, x: 0, y: 0 };
        } else {
          lastTap.current = { t: now, x: e.clientX, y: e.clientY };
        }
      }}
      onPointerCancel={() => {
        active.current = null;
      }}
    />
  );
}
