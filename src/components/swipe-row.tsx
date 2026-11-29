import { Check, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { isSwipeToMarkEnabled } from "@/lib/swipe-pref";
import { cn } from "@/lib/utils";

const THRESHOLD_PX = 72;
const VELOCITY_PX_PER_MS = 0.5;
const LOCK_TAN = Math.tan((30 * Math.PI) / 180); // ~0.577

export function SwipeRow({
  disabled,
  onSwipePresent,
  onSwipeAbsent,
  children,
}: {
  disabled?: boolean;
  onSwipePresent: () => void;
  onSwipeAbsent: () => void;
  children: ReactNode;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    mode: "pending" | "horizontal" | "vertical";
    crossed: boolean;
  } | null>(null);

  const activeDisabled = disabled || !isSwipeToMarkEnabled();

  function resetGesture() {
    gestureRef.current = null;
    setDragging(false);
    setOffsetX(0);
  }

  const ratio = Math.min(1, Math.abs(offsetX) / THRESHOLD_PX);
  const direction = offsetX > 0 ? "present" : offsetX < 0 ? "absent" : null;

  return (
    <div className="relative overflow-hidden rounded-[var(--radius-xl)]">
      {/* Revealed directional backdrop */}
      {direction && (
        <div
          aria-hidden
          style={{ opacity: ratio }}
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center px-5 text-accent-fg",
            direction === "present"
              ? "justify-start bg-safe"
              : "justify-end bg-warn",
          )}
        >
          <div className="flex items-center gap-2 font-semibold">
            {direction === "present" ? (
              <>
                <Check className="size-5" strokeWidth={2.5} />
                <span className="text-sm">Present</span>
              </>
            ) : (
              <>
                <span className="text-sm">Absent</span>
                <X className="size-5" strokeWidth={2.5} />
              </>
            )}
          </div>
        </div>
      )}

      <div
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: dragging ? "none" : "transform 180ms ease-out",
          touchAction: "pan-y",
        }}
        onPointerDown={(e) => {
          if (activeDisabled) return;
          if (e.button !== 0 && e.pointerType === "mouse") return;
          gestureRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startTime: performance.now(),
            mode: "pending",
            crossed: false,
          };
        }}
        onPointerMove={(e) => {
          const g = gestureRef.current;
          if (!g || g.pointerId !== e.pointerId || activeDisabled) return;

          const dx = e.clientX - g.startX;
          const dy = e.clientY - g.startY;
          const absX = Math.abs(dx);
          const absY = Math.abs(dy);

          if (g.mode === "pending") {
            if (absX < 8 && absY < 8) return;
            if (absX > absY && absY / Math.max(1, absX) < LOCK_TAN) {
              g.mode = "horizontal";
              setDragging(true);
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            } else {
              g.mode = "vertical";
              return;
            }
          }

          if (g.mode !== "horizontal") return;

          const clamped = Math.max(-128, Math.min(128, dx));
          setOffsetX(clamped);

          const crossedNow = Math.abs(clamped) >= THRESHOLD_PX;
          if (crossedNow && !g.crossed) {
            g.crossed = true;
            haptic("light");
          } else if (!crossedNow && g.crossed) {
            g.crossed = false;
          }
        }}
        onPointerUp={(e) => {
          const g = gestureRef.current;
          if (!g || g.pointerId !== e.pointerId) return;

          const wasHorizontal = g.mode === "horizontal";
          const dx = e.clientX - g.startX;
          const dt = Math.max(1, performance.now() - g.startTime);
          const velocity = Math.abs(dx) / dt;
          resetGesture();

          if (!wasHorizontal || activeDisabled) return;

          const triggered =
            Math.abs(dx) >= THRESHOLD_PX ||
            (velocity >= VELOCITY_PX_PER_MS && Math.abs(dx) >= 32);
          if (!triggered) return;

          haptic("success");
          if (dx > 0) {
            onSwipePresent();
          } else {
            onSwipeAbsent();
          }
        }}
        onPointerCancel={() => resetGesture()}
      >
        {children}
      </div>
    </div>
  );
}
