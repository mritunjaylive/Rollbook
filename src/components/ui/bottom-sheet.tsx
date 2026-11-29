import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function BottomSheet({
  open,
  onOpenChange,
  title,
  children,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const [dragY, setDragY] = useState(0);
  const draggingRef = useRef<{ startY: number; startTime: number } | null>(null);

  function resetDrag() {
    draggingRef.current = null;
    setDragY(0);
  }

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) resetDrag();
        onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs transition-opacity" />
        <DialogPrimitive.Content
          style={
            dragY > 0
              ? { transform: `translateY(${dragY}px)`, transition: "none" }
              : undefined
          }
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-[var(--radius-xl)] bg-page p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-card)] transition-transform duration-200 focus:outline-none",
            "sm:inset-x-auto sm:bottom-auto sm:top-[10%] sm:left-1/2 sm:max-h-[84dvh] sm:-translate-x-1/2 sm:rounded-[var(--radius-xl)] sm:pb-5",
            wide
              ? "sm:w-[min(640px,calc(100vw-2rem))]"
              : "sm:w-[min(440px,calc(100vw-2rem))]",
          )}
        >
          {/* Mobile drag handle */}
          <div
            className="mx-auto mb-3 flex w-full cursor-grab justify-center py-1 touch-none sm:hidden"
            onPointerDown={(e) => {
              draggingRef.current = { startY: e.clientY, startTime: performance.now() };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore pointer capture fallback
              }
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              const dy = Math.max(0, e.clientY - draggingRef.current.startY);
              setDragY(dy);
            }}
            onPointerUp={(e) => {
              if (!draggingRef.current) return;
              const dy = Math.max(0, e.clientY - draggingRef.current.startY);
              const dt = Math.max(1, performance.now() - draggingRef.current.startTime);
              const velocity = dy / dt;
              resetDrag();
              if (dy > 72 || velocity > 0.45) {
                onOpenChange(false);
              }
            }}
            onPointerCancel={() => resetDrag()}
          >
            <span aria-hidden className="h-1.5 w-10 rounded-full bg-line-strong" />
          </div>

          <div className="mb-4 flex items-start justify-between gap-3">
            <DialogPrimitive.Title className="font-display text-xl font-semibold tracking-tight">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close"
              className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-line/70"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
