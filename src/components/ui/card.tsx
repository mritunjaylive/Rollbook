import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-[var(--radius-xl)] bg-page p-4 shadow-[var(--shadow-card)]",
        className,
      )}
      {...props}
    />
  );
}
