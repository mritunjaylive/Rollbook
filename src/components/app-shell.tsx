import { InstallPrompt } from "@/components/install-prompt";
import { BackButtonHandler } from "@/components/back-button-handler";
import { Link, Navigate, useRouterState } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Loader2,
  Settings,
  WifiOff,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ProfileAvatar } from "@/components/profile-avatar";
import { QuickJump, QuickJumpButton } from "@/components/quick-jump";
import { Skeleton } from "@/components/ui/skeleton";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useOfflineQueueCount } from "@/lib/use-offline-queue";
import { getAvatarUrl } from "@/lib/use-profile-avatar";
import { selectActive, useSnapshot, useRollbookMutations } from "@/lib/rollbook/queries";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Today", icon: CalendarCheck },
  { to: "/timetable", label: "Routine", icon: CalendarRange },
  { to: "/subjects", label: "Subjects", icon: BookOpen },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/settings", label: "More", icon: Settings },
] as const;

export function AppShell({
  children,
  nav = true,
}: {
  children: ReactNode;
  nav?: boolean;
}) {
  const { user, isPending } = useCurrentUserState();
  const snap = useSnapshot();
  const snapshot = snap.data;
  const mut = useRollbookMutations();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  
  const profile = snapshot?.profile ?? null;

  // ALL hooks unconditionally at the top — fixes React Error #310.
  // avatarUrl is the versioned /api/avatar?v=… URL (or null).
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const offline = useOfflineQueueCount();

  useEffect(() => {
    setAvatarUrl(user?.id ? getAvatarUrl(user.id) : null);
  }, [user?.id]);

  useEffect(() => {
    function onAvatarUpdate() {
      setAvatarUrl(user?.id ? getAvatarUrl(user.id) : null);
    }
    window.addEventListener("rollbook:avatar-updated", onAvatarUpdate);
    return () => window.removeEventListener("rollbook:avatar-updated", onAvatarUpdate);
  }, [user?.id]);

  // Early returns after all hooks.
  if (isPending) return <ShellSkeleton />;
  if (!user) return <RedirectToSignIn />;
  if (snap.isLoading) return <ShellSkeleton />;

  if (!profile && pathname !== "/setup") return <Navigate to="/setup" />;

  const active = selectActive(snapshot);
  const termName = active.term?.name ?? active.semester?.semesterName;
  const subtitle = active.semester
    ? active.routines.length > 1
      ? `${active.semester.courseName} · ${termName} · ${active.semester.semesterName}`
      : `${active.semester.courseName} · ${termName}`
    : profile
      ? profile.collegeName
      : "Set up your roll";

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col bg-paper">
      <BackButtonHandler />
      <header className="sticky top-0 z-20 border-b border-line/80 bg-paper/90 px-4 py-3 backdrop-blur-md pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">

          {/* ── Logo + wordmark ── */}
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/favicon.svg"
              alt=""
              aria-hidden
              className="size-10 shrink-0 rounded-[8px]"
            />
            <div className="min-w-0">
              <p className="font-brand text-[1.35rem] font-semibold leading-tight tracking-widest text-ink">
                Rollbook
              </p>
              <p className="truncate text-xs text-ink-soft">{subtitle}</p>
            </div>
          </div>

          {/* ── Sync status, Quick jump & Avatar → taps to settings ── */}
          <div className="flex shrink-0 items-center gap-1.5">
            {(!offline.online || offline.count > 0) && (
              <span
                role="status"
                aria-live="polite"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                  !offline.online
                    ? "border-warn/30 bg-warn-soft text-warn"
                    : "border-line bg-page text-ink-soft",
                )}
              >
                {offline.syncing ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : !offline.online ? (
                  <WifiOff className="size-3.5" aria-hidden />
                ) : null}
                <span>
                  {!offline.online
                    ? offline.count > 0
                      ? `Offline (${offline.count})`
                      : "Offline"
                    : `${offline.count} waiting to sync`}
                </span>
              </span>
            )}
            <QuickJumpButton onClick={() => setQuickJumpOpen(true)} />
            {profile ? (
              <Link
                to="/settings"
                aria-label="Open settings"
                className="inline-flex size-11 items-center justify-center rounded-full"
              >
                <ProfileAvatar
                  src={avatarUrl}
                  name={profile.studentName}
                  size={38}
                />
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {profile?.scheduledDeletionDate && new Date(profile.scheduledDeletionDate).getTime() > Date.now() ? (
        <div className="bg-warn-soft text-warn px-4 py-3 text-sm flex flex-col sm:flex-row items-center justify-between gap-3 border-b border-warn/20">
          <p>
            Account scheduled for deletion in {Math.max(1, Math.ceil((new Date(profile.scheduledDeletionDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))} days. Timetable and attendance data will be permanently purged on {new Date(profile.scheduledDeletionDate).toLocaleDateString()}.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 text-warn border-warn/30 hover:bg-warn/10"
            onClick={async () => {
              await mut.cancelAccountDeletion.mutateAsync();
            }}
          >
            Cancel Deletion & Keep Account
          </Button>
        </div>
      ) : null}

      <main className={cn("min-w-0 flex-1 px-4 py-4", nav && "pb-24")}>{children}</main>

      {nav ? (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-page/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
          <ul className="mx-auto grid max-w-5xl grid-cols-5">
            {NAV.map((item) => {
              const on =
                item.to === "/"
                  ? pathname === "/"
                  : pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    replace
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                      on ? "text-accent" : "text-ink-faint hover:text-ink",
                    )}
                  >
                    <item.icon className="size-5" strokeWidth={on ? 2.2 : 1.8} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <InstallPrompt />
      <QuickJump
        subjects={active.subjects}
        open={quickJumpOpen}
        onOpenChange={setQuickJumpOpen}
      />
    </div>
  );
}

export function ShellSkeleton() {
  return (
    <div className="mx-auto min-h-dvh max-w-5xl bg-paper px-4 py-8">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="size-10 rounded-[8px] bg-line/60" />
          <div>
            <p className="font-brand text-[1.35rem] font-semibold tracking-widest text-ink">
              Rollbook
            </p>
            <Skeleton className="mt-1 h-3 w-32" />
          </div>
        </div>
        <Skeleton className="size-10 rounded-full" />
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-[auto_1fr] md:items-center">
        <Skeleton className="size-28 rounded-full" />
        <div className="space-y-3">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      </div>
      <div className="mt-8 space-y-3">
        <Skeleton className="h-32 rounded-[var(--radius-xl)]" />
        <Skeleton className="h-32 rounded-[var(--radius-xl)]" />
        <Skeleton className="h-32 rounded-[var(--radius-xl)]" />
      </div>
    </div>
  );
}
