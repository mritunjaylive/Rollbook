import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { toast } from "sonner";
import { resetSessionCache } from "@/lib/auth/session-cache";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import * as api from "./api";
import { normalizeTeachers } from "./derive";
import { useScheduleInvalidate } from "./invalidate";
import type {
  ActivityKind,
  AttendanceStatus,
  CreditType,
  Snapshot,
  SubmissionKind,
  SubmissionStatus,
} from "./types";
import { saveToOfflineQueue } from "../idb";

export const SNAPSHOT_KEY = ["rollbook-snapshot"] as const;
const rootRouteApi = getRouteApi("__root__");

export function useSnapshot() {
  const { user, isPending } = useCurrentUserState();
  const routeCtx = rootRouteApi.useRouteContext() as {
    sessionUser?: { id: string; email: string } | null;
  };
  const routeUser = routeCtx?.sessionUser ?? null;
  return useQuery({
    queryKey: SNAPSHOT_KEY,
    queryFn: () => api.getSnapshot(),
    enabled: Boolean(routeUser) || (!isPending && Boolean(user)),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function selectActive(snapshot: Snapshot | undefined) {
  if (!snapshot) {
    return {
      term: null,
      routines: [],
      semester: null,
      subjects: [],
      periods: [],
      attendance: [],
      credits: [],
      submissions: [],
      termSubjects: [],
      termPeriods: [],
      termAttendance: [],
      termCredits: [],
      termSubmissions: [],
      activities: [],
    };
  }
  const semester =
    snapshot.semesters.find((s) => s.isActive) ?? snapshot.semesters[0] ?? null;
  const term = semester?.termId
    ? (snapshot.terms.find((t) => t.id === semester.termId) ?? null)
    : (snapshot.terms.find((t) => t.isActive) ?? snapshot.terms[0] ?? null);

  const routines = term
    ? snapshot.semesters.filter((s) => s.termId === term.id)
    : snapshot.semesters.filter((s) => !s.termId);
  const termRoutinesList = routines.length > 0 ? routines : (semester ? [semester] : []);

  // Term-wide arrays across all routines in this term
  const termSemIds = new Set(termRoutinesList.map((r) => r.id));
  const termSubjects = snapshot.subjects.filter((s) => termSemIds.has(s.semesterId));
  const termPeriods = snapshot.periods.filter((p) => termSemIds.has(p.semesterId));
  const termPeriodIds = new Set(termPeriods.map((p) => p.id));
  const termSubjectIds = new Set(termSubjects.map((s) => s.id));
  const termAttendance = snapshot.attendance.filter((a) => termPeriodIds.has(a.periodId));
  const termCredits = snapshot.credits.filter((c) => termSubjectIds.has(c.subjectId));
  const termSubmissions = (snapshot.submissions ?? []).filter((r) =>
    termSubjectIds.has(r.subjectId),
  );

  // Scoped to ACTIVE ROUTINE
  const subjects = semester
    ? snapshot.subjects.filter((s) => s.semesterId === semester.id)
    : [];
  const periods = semester
    ? snapshot.periods.filter((p) => p.semesterId === semester.id)
    : [];
  const subjectIds = new Set(subjects.map((s) => s.id));
  const periodIds = new Set(periods.map((p) => p.id));
  const attendance = snapshot.attendance.filter((a) => periodIds.has(a.periodId));
  const credits = snapshot.credits.filter((c) => subjectIds.has(c.subjectId));
  const submissions = (snapshot.submissions ?? []).filter((r) => subjectIds.has(r.subjectId));

  return {
    term,
    routines: termRoutinesList,
    semester,
    subjects,
    periods,
    attendance,
    credits,
    submissions,
    termSubjects,
    termPeriods,
    termAttendance,
    termCredits,
    termSubmissions,
    activities: snapshot.activities,
  };
}

/** Returns the active term (if any) from the snapshot. */
export function selectActiveTerm(snapshot: Snapshot | undefined) {
  if (!snapshot) return null;
  return snapshot.terms.find((t) => t.isActive) ?? snapshot.terms[0] ?? null;
}

export function useArchiveTermSnapshot(termId: string | null) {
  const { user, isPending } = useCurrentUserState();
  return useQuery({
    queryKey: ["rollbook-archive-term", termId],
    queryFn: () => api.getArchiveTermSnapshot({ data: { termId: termId! } }),
    enabled: !isPending && Boolean(user) && Boolean(termId),
    staleTime: 5 * 60 * 1000,
  });
}

export function useInvalidateSnapshot() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: SNAPSHOT_KEY });
}

export function useRollbookMutations() {
  const invalidate = useInvalidateSnapshot();
  const scheduleInvalidate = useScheduleInvalidate(SNAPSHOT_KEY);
  const qc = useQueryClient();

  const upsertProfile = useMutation({
    mutationFn: (data: {
      studentName: string;
      studentId: string;
      collegeName: string;
      thresholdPercent?: number;
      timezone?: string | null;
      session?: string | null;
    }) => api.upsertProfile({ data }),
    onSuccess: () => invalidate(),
  });

  const updateTimezone = useMutation({
    mutationFn: (timezone: string) => api.updateTimezone({ data: { timezone } }),
    // Fire-and-forget — no snapshot invalidation needed; profile is re-fetched on
    // next load anyway.
  });

  const upsertSemester = useMutation({
    mutationFn: (data: {
      id?: string;
      termId?: string | null;
      courseName?: string;
      semesterName: string;
      startDate?: string | null;
      makeActive?: boolean;
    }) => api.upsertSemester({ data }),
    onSuccess: () => invalidate(),
  });

  const setActiveSemester = useMutation({
    mutationFn: (id: string) => api.setActiveSemester({ data: { id } }),
    onSuccess: () => invalidate(),
  });

  const setSemesterClassesOver = useMutation({
    mutationFn: (data: { id: string; classesOver: boolean }) =>
      api.setSemesterClassesOver({ data }),
    onSuccess: () => invalidate(),
  });

  const upsertSubject = useMutation({
    mutationFn: (data: {
      id?: string;
      semesterId: string;
      name: string;
      code?: string | null;
      defaultTeacher?: string | null;
      teachers?: string[];
      description?: string | null;
    }) => api.upsertSubject({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      const teachers = normalizeTeachers(newData.teachers, newData.defaultTeacher);
      const primaryTeacher = teachers[0] ?? null;
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          if (newData.id) {
            // Edit: update in-place
            return {
              ...old,
              subjects: old.subjects.map((s) =>
                s.id === newData.id
                  ? {
                      ...s,
                      name: newData.name,
                      code: newData.code ?? null,
                      defaultTeacher: primaryTeacher,
                      teachers,
                      description: newData.description ?? null,
                    }
                  : s,
              ),
            };
          } else {
            // Create: insert temp row
            return {
              ...old,
              subjects: [
                ...old.subjects,
                {
                  id: "temp-" + Date.now(),
                  semesterId: newData.semesterId,
                  name: newData.name,
                  code: newData.code ?? null,
                  defaultTeacher: primaryTeacher,
                  teachers,
                  description: newData.description ?? null,
                  closed: false,
                  originSubjectId: null,
                },
              ],
            };
          }
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
    },
    onSettled: () => invalidate(),
  });

  const setSubjectClosed = useMutation({
    mutationFn: (data: { id: string; closed: boolean }) =>
      api.setSubjectClosed({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            subjects: old.subjects.map((s) =>
              s.id === newData.id ? { ...s, closed: newData.closed } : s,
            ),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const deleteSubject = useMutation({
    mutationFn: (id: string) => api.deleteSubject({ data: { id } }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          // Cascade-remove dependent rows to keep stats correct
          const deletedPeriodIds = new Set(
            old.periods.filter((p) => p.subjectId === id).map((p) => p.id),
          );
          return {
            ...old,
            subjects: old.subjects.filter((s) => s.id !== id),
            periods: old.periods.filter((p) => p.subjectId !== id),
            attendance: old.attendance.filter((a) => !deletedPeriodIds.has(a.periodId)),
            credits: old.credits.filter((c) => c.subjectId !== id),
            submissions: (old.submissions ?? []).filter((r) => r.subjectId !== id),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _id, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const upsertPeriod = useMutation({
    mutationFn: (data: {
      id?: string;
      semesterId: string;
      subjectId: string;
      dayOfWeek: number;
      periodNumber: number;
      startTime: string;
      endTime: string;
      teacherName?: string;
      replaceExisting?: boolean;
    }) => api.upsertPeriod({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          const replacedIds = newData.replaceExisting
            ? new Set(
                old.periods
                  .filter(
                    (p) =>
                      p.semesterId === newData.semesterId &&
                      p.dayOfWeek === newData.dayOfWeek &&
                      p.periodNumber === newData.periodNumber &&
                      p.id !== newData.id,
                  )
                  .map((p) => p.id),
              )
            : new Set<string>();
          const basePeriods =
            replacedIds.size > 0
              ? old.periods.filter((p) => !replacedIds.has(p.id))
              : old.periods;
          const baseAttendance =
            replacedIds.size > 0
              ? old.attendance.filter((a) => !replacedIds.has(a.periodId))
              : old.attendance;

          if (newData.id) {
            // Edit: update in-place
            return {
              ...old,
              attendance: baseAttendance,
              periods: basePeriods.map((p) =>
                p.id === newData.id
                  ? {
                      ...p,
                      subjectId: newData.subjectId,
                      dayOfWeek: newData.dayOfWeek,
                      periodNumber: newData.periodNumber,
                      startTime: newData.startTime,
                      endTime: newData.endTime,
                      teacherName: newData.teacherName ?? p.teacherName,
                    }
                  : p,
              ),
            };
          } else {
            // Create: insert temp row
            return {
              ...old,
              attendance: baseAttendance,
              periods: [
                ...basePeriods,
                {
                  id: "temp-" + Date.now(),
                  semesterId: newData.semesterId,
                  subjectId: newData.subjectId,
                  dayOfWeek: newData.dayOfWeek,
                  periodNumber: newData.periodNumber,
                  startTime: newData.startTime,
                  endTime: newData.endTime,
                  teacherName: newData.teacherName ?? "",
                },
              ],
            };
          }
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
    },
    onSettled: () => invalidate(),
  });

  const deletePeriod = useMutation({
    mutationFn: (id: string) => api.deletePeriod({ data: { id } }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            periods: old.periods.filter((p) => p.id !== id),
            attendance: old.attendance.filter((a) => a.periodId !== id),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _id, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const markAttendance = useMutation({
    mutationFn: async (data: {
      periodId: string;
      date: string;
      status: AttendanceStatus;
    }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await saveToOfflineQueue({
          url: "/api/sync",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "markAttendance", data }),
        });
        if ("serviceWorker" in navigator) {
          try {
            const reg = await navigator.serviceWorker.ready;
            // @ts-expect-error sync is not strictly typed in standard lib
            if (reg.sync) await reg.sync.register("sync-attendance");
          } catch (e) {
            console.error("Failed to register sync", e);
          }
        }
        return null; // Optimistic return
      }
      return api.markAttendance({ data });
    },
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          const newAttendance = [...old.attendance];
          const existingIndex = newAttendance.findIndex(
            (a) => a.periodId === newData.periodId && a.date === newData.date
          );
          const newEntry = {
            id: existingIndex >= 0 ? newAttendance[existingIndex].id : "temp-" + Date.now(),
            periodId: newData.periodId,
            date: newData.date,
            status: newData.status,
          };
          if (existingIndex >= 0) {
            newAttendance[existingIndex] = newEntry;
          } else {
            newAttendance.push(newEntry);
          }
          return { ...old, attendance: newAttendance };
        });
      }
      return { previousSnapshot };
    },
    onSuccess: (res, vars) => {
      if (!res?.id) return;
      qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
        if (!old) return old;
        return {
          ...old,
          attendance: old.attendance.map((a) =>
            a.periodId === vars.periodId && a.date === vars.date
              ? { ...a, id: res.id }
              : a,
          ),
        };
      });
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
  });

  const markDayStatus = useMutation({
    mutationFn: async (data: {
      date: string;
      status: AttendanceStatus;
      periodIds: string[];
    }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await saveToOfflineQueue({
          url: "/api/sync",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "markDayStatus", data }),
        });
        if ("serviceWorker" in navigator) {
          try {
            const reg = await navigator.serviceWorker.ready;
            // @ts-expect-error sync is not strictly typed in standard lib
            if (reg.sync) await reg.sync.register("sync-attendance");
          } catch (e) {
            console.error("Failed to register sync", e);
          }
        }
        return null;
      }
      return api.markDayStatus({ data });
    },
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          const newAttendance = [...old.attendance];
          for (const periodId of newData.periodIds) {
            const existingIndex = newAttendance.findIndex(
              (a) => a.periodId === periodId && a.date === newData.date
            );
            const newEntry = {
              id: existingIndex >= 0 ? newAttendance[existingIndex].id : "temp-" + Date.now() + "-" + periodId,
              periodId,
              date: newData.date,
              status: newData.status,
            };
            if (existingIndex >= 0) {
              newAttendance[existingIndex] = newEntry;
            } else {
              newAttendance.push(newEntry);
            }
          }
          return { ...old, attendance: newAttendance };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const clearAttendance = useMutation({
    mutationFn: async (data: { periodId: string; date: string }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await saveToOfflineQueue({
          url: "/api/sync",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "clearAttendance", data }),
        });
        if ("serviceWorker" in navigator) {
          try {
            const reg = await navigator.serviceWorker.ready;
            // @ts-expect-error sync is not strictly typed in standard lib
            if (reg.sync) await reg.sync.register("sync-attendance");
          } catch (e) {
            console.error("Failed to register sync", e);
          }
        }
        return null;
      }
      return api.clearAttendance({ data });
    },
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            attendance: old.attendance.filter(
              (a) => !(a.periodId === newData.periodId && a.date === newData.date)
            ),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const addCreditGrant = useMutation({
    mutationFn: (data: {
      subjectId: string;
      amount: number;
      type: CreditType;
      teacherName?: string;
      grantedOn: string;
      note?: string | null;
    }) => api.addCreditGrant({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            credits: [
              ...old.credits,
              {
                id: "temp-" + Date.now(),
                subjectId: newData.subjectId,
                amount: newData.amount,
                type: newData.type,
                teacherName: newData.teacherName ?? "",
                grantedOn: newData.grantedOn,
                note: newData.note ?? null,
              },
            ],
          };
        });
      }
      return { previousSnapshot };
    },
    onSuccess: (res, vars) => {
      if (!res?.id) return;
      qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
        if (!old) return old;
        let replaced = false;
        return {
          ...old,
          credits: old.credits.map((c) => {
            if (
              !replaced &&
              c.id.startsWith("temp-") &&
              c.subjectId === vars.subjectId &&
              c.grantedOn === vars.grantedOn
            ) {
              replaced = true;
              return { ...c, id: res.id };
            }
            return c;
          }),
        };
      });
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const updateCreditGrant = useMutation({
    mutationFn: (data: {
      id: string;
      subjectId: string;
      amount: number;
      type: CreditType;
      teacherName?: string;
      grantedOn: string;
      note?: string | null;
    }) => api.updateCreditGrant({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            credits: old.credits.map((c) =>
              c.id === newData.id
                ? {
                    ...c,
                    subjectId: newData.subjectId,
                    amount: newData.amount,
                    type: newData.type,
                    teacherName: newData.teacherName ?? "",
                    grantedOn: newData.grantedOn,
                    note: newData.note || null,
                  }
                : c,
            ),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const deleteCreditGrant = useMutation({
    mutationFn: (id: string) => api.deleteCreditGrant({ data: { id } }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return { ...old, credits: old.credits.filter((c) => c.id !== id) };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _id, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const upsertSubjectSubmission = useMutation({
    mutationFn: (data: {
      id?: string;
      subjectId: string;
      kind: SubmissionKind;
      topic: string;
      submittedOn: string;
      status?: SubmissionStatus;
      dueOn?: string | null;
      notes?: string | null;
    }) => api.upsertSubjectSubmission({ data }),
    onMutate: async (newData) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          const current = old.submissions ?? [];
          const normalizedNotes = newData.notes?.trim() ? newData.notes.trim() : null;
          const status: SubmissionStatus = newData.status ?? "submitted";
          const dueOn = newData.dueOn ? newData.dueOn : null;
          if (newData.id) {
            return {
              ...old,
              submissions: current.map((r) =>
                r.id === newData.id
                  ? {
                      ...r,
                      subjectId: newData.subjectId,
                      kind: newData.kind,
                      topic: newData.topic.trim(),
                      submittedOn: newData.submittedOn,
                      status,
                      dueOn,
                      notes: normalizedNotes,
                    }
                  : r,
              ),
            };
          }
          const tempId = `temp-submission-${Date.now()}`;
          return {
            ...old,
            submissions: [
              {
                id: tempId,
                subjectId: newData.subjectId,
                kind: newData.kind,
                topic: newData.topic.trim(),
                submittedOn: newData.submittedOn,
                status,
                dueOn,
                notes: normalizedNotes,
              },
              ...current,
            ],
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _newData, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const deleteSubjectSubmission = useMutation({
    mutationFn: (id: string) => api.deleteSubjectSubmission({ data: { id } }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: SNAPSHOT_KEY });
      const previousSnapshot = qc.getQueryData<Snapshot>(SNAPSHOT_KEY);
      if (previousSnapshot) {
        qc.setQueryData<Snapshot>(SNAPSHOT_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            submissions: (old.submissions ?? []).filter((r) => r.id !== id),
          };
        });
      }
      return { previousSnapshot };
    },
    onError: (_err, _id, context) => {
      if (context?.previousSnapshot) {
        qc.setQueryData(SNAPSHOT_KEY, context.previousSnapshot);
      }
      scheduleInvalidate();
    },
    onSettled: () => scheduleInvalidate(),
  });

  const upsertActivity = useMutation({
    mutationFn: (data: {
      id?: string;
      kind: ActivityKind;
      name: string;
      activityDate: string;
      startTime: string;
      endTime: string;
      description: string;
      credits: number | null;
    }) => api.upsertActivity({ data }),
    onSuccess: () => scheduleInvalidate(),
  });

  const deleteActivity = useMutation({
    mutationFn: (id: string) => api.deleteActivity({ data: { id } }),
    onSuccess: () => scheduleInvalidate(),
  });

  const importSnapshot = useMutation({
    mutationFn: (data: Snapshot & { version: 1 }) =>
      api.importSnapshot({ data }),
    onSuccess: () => invalidate(),
  });

  const archiveRoutine = useMutation({
    mutationFn: (data: { semesterId: string; newSemesterName: string; termId?: string | null }) =>
      api.archiveRoutine({ data }),
    onSuccess: () => invalidate(),
  });

  const importRoutineCsv = useMutation({
    mutationFn: (data: {
      semesterId: string;
      mode: "merge" | "replace";
      rows: Array<{
        dayOfWeek: number;
        periodNumber: number;
        startTime: string;
        endTime: string;
        subjectName: string;
        subjectCode: string | null;
        teacherName: string;
      }>;
    }) => api.importRoutineCsv({ data }),
    onSuccess: () => invalidate(),
  });

  const upsertTerm = useMutation({
    mutationFn: (data: {
      id?: string;
      name: string;
      startDate?: string | null;
      endDate?: string | null;
      makeActive?: boolean;
    }) => api.upsertTerm({ data }),
    onSuccess: () => invalidate(),
  });

  const setTermClassesOver = useMutation({
    mutationFn: (data: { id: string; classesOver: boolean }) =>
      api.setTermClassesOver({ data }),
    onSuccess: () => invalidate(),
  });

  const moveRoutineToTerm = useMutation({
    mutationFn: (data: { routineId: string; termId: string | null }) =>
      api.moveRoutineToTerm({ data }),
    onSuccess: () => invalidate(),
  });

  const deleteSemester = useMutation({
    mutationFn: (id: string) => api.deleteSemester({ data: { id } }),
    onSuccess: () => invalidate(),
  });

  const deleteTerm = useMutation({
    mutationFn: (data: { id: string; deleteRoutines?: boolean } | string) => {
      const payload = typeof data === "string" ? { id: data } : data;
      return api.deleteTerm({ data: payload });
    },
    onSuccess: () => invalidate(),
  });

  const setActiveTerm = useMutation({
    mutationFn: (id: string) => api.setActiveTerm({ data: { id } }),
    onSuccess: () => invalidate(),
  });

  const upsertHoliday = useMutation({
    mutationFn: (data: {
      id?: string;
      name: string;
      startDate: string;
      endDate: string;
    }) => api.upsertHoliday({ data }),
    onSuccess: () => scheduleInvalidate(),
  });

  const deleteHoliday = useMutation({
    mutationFn: (id: string) => api.deleteHoliday({ data: { id } }),
    onSuccess: () => scheduleInvalidate(),
  });

  const getFullBackup = useMutation({
    mutationFn: () => api.getFullBackup(),
  });

  const requestAccountDeletion = useMutation({
    mutationFn: (password: string) => api.requestAccountDeletion({ data: { password } }),
    onSuccess: () => {
      resetSessionCache();
      invalidate();
      qc.clear();
    },
  });

  const cancelAccountDeletion = useMutation({
    mutationFn: () => api.cancelAccountDeletion(),
    onSuccess: () => {
      invalidate();
      toast.success("Account deletion cancelled. Your records are safe.");
    },
  });

  return {
    upsertProfile,
    updateTimezone,
    upsertTerm,
    setTermClassesOver,
    deleteTerm,
    setActiveTerm,
    upsertSemester,
    setActiveSemester,
    setSemesterClassesOver,
    moveRoutineToTerm,
    deleteSemester,
    upsertSubject,
    setSubjectClosed,
    deleteSubject,
    upsertPeriod,
    deletePeriod,
    markAttendance,
    markDayStatus,
    clearAttendance,
    addCreditGrant,
    updateCreditGrant,
    deleteCreditGrant,
    upsertSubjectSubmission,
    deleteSubjectSubmission,
    upsertActivity,
    deleteActivity,
    importSnapshot,
    archiveRoutine,
    importRoutineCsv,
    upsertHoliday,
    deleteHoliday,
    getFullBackup,
    requestAccountDeletion,
    cancelAccountDeletion,
  };
}
