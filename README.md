# Rollbook 📚 `v3.1.0`

> Modern, privacy-focused college attendance tracking, bunk planning, and credit management application built on TanStack Start, React 19, Tailwind CSS, Better Auth, and dual-mode PostgreSQL (Embedded PGLite & Cloud Neon). Installable as a PWA for offline-ready access on any device.

---

## 📑 Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
  - [1. Dashboard & Quick Mark](#1-dashboard--quick-mark)
  - [2. Semesters & Routines](#2-semesters--routines)
  - [3. Intelligent Attendance & Bunk Intelligence](#3-intelligent-attendance--bunk-intelligence)
  - [4. Teacher Credit & Coursework Tracking](#4-teacher-credit--coursework-tracking)
  - [5. Visual Analytics, Subject Details & Calendar](#5-visual-analytics-subject-details--calendar)
  - [6. Extracurricular Participation Tracking](#6-extracurricular-participation-tracking)
  - [7. Holiday & Exam Mode](#7-holiday--exam-mode)
  - [8. Data Portability, Reports & Settings](#8-data-portability-reports--settings)
  - [9. Notifications & Smart Alerts](#9-notifications--smart-alerts)
- [System Architecture](#system-architecture)
  - [High-Level Architecture Diagram](#high-level-architecture-diagram)
  - [Directory Structure](#directory-structure)
  - [Core Tech Stack](#core-tech-stack)
- [Database Schema & Migrations](#database-schema--migrations)
  - [Dual-Mode Database Engine (PGLite & Neon)](#dual-mode-database-engine-pglite--neon)
  - [Data Model & Entities](#data-model--entities)
- [Attendance & Bunk Algorithms](#attendance--bunk-algorithms)
  - [Mathematical Formulations](#mathematical-formulations)
- [Authentication & Security](#authentication--security)
- [Performance & Architecture Optimizations](#performance--architecture-optimizations)
- [PWA & Offline](#pwa--offline)
- [Getting Started & Development](#getting-started--development)
  - [Prerequisites](#prerequisites)
  - [Environment Variables](#environment-variables)
  - [Installation & Running](#installation--running)
  - [Available Scripts](#available-scripts)
- [Deployment](#deployment)

---

## Overview

**Rollbook** is designed specifically for college and university students managing attendance percentage requirements (e.g., 75% or 80% threshold). Unlike generic tracker apps, Rollbook factors in real-world academic dynamics:

- **Term → Routine hierarchy** — Academic years are organized into **Semesters** (Terms) which contain one or more **Routines** (timetables). Switch between routines within the same semester without losing history; view term-wide aggregated attendance across all routines.
- **Timetable-driven sessions** with period numbers, time slots, day-of-week slots, and per-slot teacher allocations.
- **Multi-teacher support** — each period slot can have its own teacher override on top of the subject's default faculty.
- **Teacher credit allowances** (compensatory attendance for assignments, notes, lab work, or departmental projects) alongside a separate **non-credit coursework log** (`Assignments & presentations`) with status and due dates.
- **Exact bunk & end-date projections** ("How many classes can I safely miss without dropping below threshold, or before exams start?").
- **Recovery calculations** ("How many consecutive classes must I attend to recover my standing?").
- **Routine archiving & CSV import** — archive mid-semester timetable changes while keeping historical attendance intact, view past terms read-only, or import/merge weekly routines from CSV.
- **Offline-ready and zero-setup local storage** using **PGLite** (Postgres in WASM) when running locally or in development, with frictionless migration to **Neon Serverless PostgreSQL** in production.
- **Background Sync API Integration** — Seamlessly marks your attendance while disconnected, surfaces an offline/pending queue indicator in the header, and automatically syncs when connectivity returns.
- **Native-Like App Feeling** — Clean PWA history management with an Android-style exit interceptor (press back twice to exit) instead of infinite back button loops.

---

## Key Features

### 1. Dashboard & Quick Mark
- **Next-Class Countdown Card**: Automatically identifies your active class (`now · ends …`) or next scheduled class (`in X min`, `tomorrow`, including break gaps and Sunday → Monday rollover) with a 30-second visibility-aware ticker.
- **Context-Aware Mark Pad & Swipe Gestures**: Displays today's scheduled classes according to day-of-week. Swipe cards right (`Present`) or left (`Absent`) with haptic feedback and a 6-second **Undo** toast, or tap `MarkPad` buttons (`Present`, `Absent`, `Holiday`, `Not held`). Includes a **Compact view** card density toggle for busy timetables.
- **Mark All Present & Day Progress**: Mark all remaining unmarked periods on Today in one tap (with Undo), tracked by a live `"X of Y marked"` segmented progress bar.
- **Catch-Up & Coursework Nudges**: Alerts you when past scheduled days have unmarked classes (deep-linking straight to that date in Calendar) or when assignments/presentations are marked `Pending`.
- **Actual-Attendance Color Coding & Threshold Ticks**: Progress rings, card borders, and status badges reflect actual physical attendance against your threshold (marked by a tick on progress bars), while still reporting credit-adjusted shortfalls separately.
- **Quick Jump (`Ctrl+K` / `/`) & Onboarding Checklist**: Keyboard command palette to jump to any subject or page, plus a dismissible getting-started checklist for new accounts.
- **Offline Marking Queue & Sync Pill**: Queues marks (and clears) in IndexedDB when offline, displays a header pill (`Offline` / `N waiting to sync`), and auto-syncs via Service Worker Background Sync on reconnect.

### 2. Semesters & Routines
- **Two-level hierarchy**:
  - **Semester** (Term) — the academic period, e.g. "Odd Semester 2025-26". Carries optional start/end dates (exam cutoff), `classes_over`, and an `is_active` flag.
  - **Routine** — the weekly timetable inside a semester. A semester can have multiple routines (e.g. before and after a mid-semester schedule change).
- **Semester management** (Settings → Semesters):
  - Create, edit (name & exam/end date), activate, or delete semesters.
  - **Read-Only Archive Viewer**: Inspect any inactive/past semester’s attendance table, routines, and coursework count in a slide-up sheet without switching your active term.
  - Switching to a semester automatically activates its most recent routine.
- **Routine management** within each semester:
  - Create, **rename** (and adjust `startDate`), switch, move to another semester, or delete routines.
  - **Bulk CSV Routine Import & Export**: Export any routine to CSV or import with live colored day-grid preview, `"new"`/`"update"` tags, and safe **Merge** (preserves existing period IDs and marks) or **Replace** confirmation modes.
  - **Color-Coded Live Schedule**: Deterministic per-subject identity colors (`--subj-1`…`--subj-10`) preserved across archived routines, highlighting Today’s column/tab, the live **"Now"** period, mobile day period counts, and **Break** dividers (`≥ 10 min` gaps).
- **Term-wide attendance reporting**: The PDF report, charts, and subject pages aggregate attendance across all routines in the active semester using `origin_subject_id`.
- **Dynamic Weekly Timetable**:
  - Monday–Saturday only (Sunday is intentionally excluded).
  - Per-slot teacher overrides, conflict prevention over `(user_id, semester_id, day_of_week, period_number)`, and Undo toast when deleting periods with no attendance marks.
- **Class Timetable Sharing**: Generate a unique invite link or QR code to share your routine with classmates for one-tap import.

### 3. Intelligent Attendance & Bunk Intelligence
- **Threshold Enforcement**: Customizable threshold percentage (default: 75%).
- **Raw vs. Effective Attendance**:
  - **Raw %**: Represents actual physical presence $\frac{\text{Present}}{\text{Hosted}} \times 100$ (used for Safe/Unsafe visual status).
  - **Effective %**: Adjusts for academic credits $\frac{\text{Present} + \text{Credits}}{\text{Hosted}} \times 100$.
- **Margin Predictor & End-Date Projection**: Interactive simulator on every subject page with single-class and weekly (`-1 wk` / `+1 wk`) steppers, plus automatic remaining-class & max-achievable attendance forecasts when the semester's exam/end date is set.

### 4. Teacher Credit & Coursework Tracking
- **Academic Grace Credits (`credit_grants`)**: Track teacher-granted compensatory classes (`notes`, `assignment`, `project`, `other`) in a visual vertical **credit timeline** with per-type icons, expandable multi-line remarks, per-type totals, edit, and 6s Undo removal.
- **Assignments & Presentations Log (`subject_submissions`)**: Dedicated per-subject log for assignments, presentations, seminars, vivas, labs, and projects with **date, topic, optional due date, notes, and status** (`Pending`, `Submitted`, `Reviewed`). **Awards zero attendance credit** and never alters `stats.ts` attendance calculations; includes an optional appendix on `/report`.

### 5. Visual Analytics, Subject Details & Calendar
- **Subjects Directory**: Sort (`At risk first`, `A–Z`, `Lowest %`), filter (`All`, `At risk`, `Safe`, `Completed`), left status stripes, icon+text chips, pending coursework badges, and single-card animated inline expand panels.
- **Interactive Monthly Calendar (`/calendar`)**:
  - Color-coded status dots (`Present`, `Absent`, `Holiday / Not held`) plus **hollow amber dots** for past days with unmarked scheduled classes and a **"Jump to YYYY-MM-DD"** catch-up shortcut.
  - Horizontal month swipe navigation, swipe-to-mark period cards, Undo toasts, and a mobile **BottomSheet** day drawer below `md`.
  - **Archived Routine Guard**: Past days belonging to an archived routine display recorded history read-only without exposing current-routine marking controls.
  - **Future Date View**: Displays scheduled classes in read-only mode.
- **Subject-Specific Deep Dives (`/subjects/$subjectId`)**:
  - Sticky `IntersectionObserver` summary bar when scrolling past the title, subject details/multi-teacher list, **Weekly Mon–Sat heatmap** (scrollable, glyph-accessible, tap-for-detail sheet), per-subject **Attendance calendar** (with swipe & undo parity), **Assignments & presentations**, **Teacher credit** timeline, and **Margin Predictor**.
- **Per-subject completion toggle**: Mark individual subjects as completed without closing the whole semester.

### 6. Extracurricular Participation Tracking
- **Activity Log**: Keep a dated log of workshops, fests, games, and other events you took part in.
- **Credit Integration**: Optionally associate participation events with credit points to keep a holistic view of your academic and extracurricular standing.

### 7. Holiday & Exam Mode
- **Pause Tracking**: Automatically pause notifications and strict tracking during college breaks, festivals, or exam weeks.
- **Custom Ranges**: Define your own break periods with start and end dates directly from Settings. Daily reminders will silently skip delivering during these active periods.

### 8. Data Portability, Reports & Settings
- **Attendance Summary Report & Charts (`/report`)**: Clean, printable semester report featuring responsive, accessible SVG charts (**Subjects vs threshold** horizontal bar chart with credit-adjusted effective % markers, and interactive cumulative **Attendance trend** line chart with subject filter), an optional **Assignments & presentations** appendix, CSV export, and PDF print layout.
- **JSON Snapshot Export & Restore**: Download or restore complete user data (`profile`, `terms`, `semesters`, `subjects`, `periods`, `attendance`, `credits`, `submissions`, `activities`, `holidays`) in one portable JSON file (avatars excluded and stored separately via `/api/avatar`).
- **Appearance, Gestures & Accessibility**: Light / Dark / System theme toggle, responsive mobile **BottomSheet** dialogs across all modals, WCAG AA contrast tokens, reduced-motion support, plus toggles for **Swipe to mark** and **Haptic feedback**.
- **Locked Profile View & Picture**: Profile details lock safely in read-only mode until clicking **Edit**; upload an avatar photo (max 50 KB) cached for 24h via `/api/avatar`.
- **PWA Install Prompt**: Offers one-tap home screen installation in supported browsers.

### 9. Notifications & Smart Alerts
- **Welcome Email**: New users automatically receive a customized welcome email on registration via Resend.
- **Push Notifications (Web Push)**: Subscribe to daily class summaries at 7:00 AM IST and get alerts if your attendance drops below your threshold. Works natively on browsers and mobile devices when installed as a PWA. (Requires VAPID keys and Vercel Cron).
- **Smart Notification Actions**: Morning push notifications include quick-action buttons directly in the notification drawer:
  - **"Mark All Present"** and **"Sick Day"** allow you to instantly mark attendance for the whole day without opening the app!
  - Built securely using zero-click background sync and temporary JWTs.

---

## System Architecture

### High-Level Architecture Diagram

```
+-------------------------------------------------------------------------+
|                              Browser (Client)                           |
|  - React 19 + TanStack Router (File-based routing)                     |
|  - Tailwind CSS + Lucide Icons + Sonner (Toasts)                        |
|  - State: TanStack Query + Local React Hooks                            |
+-------------------------------------------------------------------------+
                                     |
                       HTTP / Server Actions (RPC)
                                     |
+-------------------------------------------------------------------------+
|                        TanStack Start Server Layer                      |
|  - Server Functions (`createServerFn`)                                  |
|  - Auth Middleware & Session Isolation (`authMiddleware`)               |
|  - Better Auth Gateway (`/api/auth/*`)                                  |
+-------------------------------------------------------------------------+
                                     |
                     Unified Database Abstraction (`Sql`)
                                     |
         +---------------------------+---------------------------+
         |                                                       |
  [Development / Preview]                                  [Production]
         v                                                       v
+-----------------------------+               +-----------------------------+
|    Embedded WASM PGLite     |               |      Neon PostgreSQL        |
|  - Zero config, in-memory   |               |  - Scalable serverless DB   |
|  - Auto-applied migrations  |               |  - Connection pooling       |
+-----------------------------+               +-----------------------------+
```

### Directory Structure

```
Rollbook/
├── migrations/                     # SQL migration files (applied in order)
│   ├── 0001_auth.sql              # Better Auth tables
│   ├── 0002_rollbook.sql          # Core entities (profiles, semesters, subjects, periods, attendance)
│   ├── 0003_subject_description.sql
│   ├── 0004_avatar.sql
│   ├── 0005_activities.sql
│   ├── 0006_push_subscriptions.sql
│   ├── 0007_holidays.sql
│   ├── 0008_shared_routines.sql
│   ├── 0009_verify_existing_users.sql
│   ├── 0010_account_deletion_and_archive.sql
│   ├── 0011_profile_timezone.sql
│   ├── 0012_terms_and_session.sql  # Terms table, term_id on semesters, origin_subject_id, session
│   ├── 0013_term_classes_over_and_backfill.sql # classes_over on terms, backfill term_id
│   ├── 0014_subject_teachers.sql   # Multi-teacher normalized table per subject
│   ├── 0015_subject_submissions.sql# Non-credit assignments & presentations log
│   ├── 0016_submission_status_due.sql # Status (pending/submitted/reviewed) & due_on
│   ├── 0017_perf_indexes.sql      # Composite indexes on semesters & periods
│   └── auth/                      # Upstream auth definitions
├── public/                         # Static assets, PWA icons, manifest, sw.js
├── scripts/                        # Database migration, preview & test runners
│   ├── migrate.mjs                # Production migration executor
│   ├── migration-plan.mjs         # Migration diffing & sequencing
│   └── with-app-env.mjs           # Environment loader wrapper
├── src/
│   ├── components/                # Modular UI components
│   │   ├── ui/                    # Base primitives (Button, Card, Dialog/BottomSheet, Input, Skeleton)
│   │   ├── app-shell.tsx          # Navigation header, offline pill, quick search, bottom nav
│   │   ├── back-button-handler.tsx# Android-style native PWA back interceptor
│   │   ├── credit-form.tsx        # Dialog to grant & edit teacher credits
│   │   ├── edit-routine-dialog.tsx# Routine name & startDate editor
│   │   ├── install-prompt.tsx     # PWA "Add to Home Screen" banner
│   │   ├── mark-pad.tsx           # Quick-marking pad (standard & compact)
│   │   ├── percent-ring.tsx       # SVG circular progress ring for attendance %
│   │   ├── profile-avatar.tsx     # Avatar component (photo or initial fallback)
│   │   ├── quick-jump.tsx         # Ctrl+K / / command palette for subjects & pages
│   │   ├── share-dialog.tsx       # QR code and invite link generator
│   │   ├── stats-line.tsx         # Metric summary badges & threshold tick bar
│   │   ├── subject-attendance-calendar.tsx # Per-subject monthly calendar with swipe
│   │   ├── subject-heatmap.tsx    # Scrollable Mon–Sat attendance heatmap & cell sheet
│   │   ├── subject-submissions.tsx# Coursework tracker (pending/submitted/reviewed)
│   │   └── swipe-row.tsx          # Pointer swipe-to-mark gesture wrapper
│   ├── lib/
│   │   ├── auth/                  # Better Auth server, client, middleware & session cache (`session-cache.ts`)
│   │   ├── db.ts                  # Dual-source SQL driver (PGLite vs Neon), `withTransaction`, pool tuning
│   │   ├── density-pref.ts        # Compact Today view localStorage preference
│   │   ├── env.server.ts          # Server environment validation
│   │   ├── haptics.ts             # Reduced-motion & toggle-aware navigator.vibrate
│   │   ├── idb.ts                 # IndexedDB wrapper for offline queue + change events
│   │   ├── swipe-pref.ts          # Swipe-to-mark toggle localStorage preference
│   │   ├── use-offline-queue.ts   # Reactive offline & pending sync queue counter hook
│   │   ├── use-undo-toast.ts      # 6-second Sonner Undo action toast helper
│   │   └── rollbook/              # Core business logic
│   │       ├── api.ts             # Server functions (RPC endpoints)
│   │       ├── bulk.ts            # Chunked parameterized `bulkInsert` helper
│   │       ├── catch-up.ts        # Unmarked past days scanner (excludes Sundays/holidays)
│   │       ├── days.ts            # Weekdays, submission/credit kinds, Zod validators
│   │       ├── derive.ts          # Snapshot aggregations (per-subject & term-wide)
│   │       ├── heatmap.ts         # Mon–Sat weekly heatmap bucketing
│   │       ├── invalidate.ts      # Debounced React Query invalidation & offline guard
│   │       ├── next-class.ts      # Next-class countdown & Sunday rollover helper
│   │       ├── projection.ts      # Term end-date remaining classes & max % forecast
│   │       ├── queries.ts         # React Query hooks & optimistic cache management
│   │       ├── routine-csv.ts     # Weekly routine CSV parser & serializer
│   │       ├── stats.ts           # Bunk, recovery, actual safety & percentage calculations
│   │       ├── subject-color.ts   # Deterministic 10-color subject identity hashing
│   │       ├── trend.ts           # Cumulative weekly attendance trend calculation
│   │       ├── types.ts           # Domain models & TypeScript interfaces
│   │       ├── *.test.ts          # Unit tests (helpers, schemas, CSV, stats, invalidation)
│   │       └── upsert-pglite.test.ts # PGLite integration tests for SQL queries, bulk inserts & transactions
│   ├── routes/                    # TanStack file-based router pages
│   │   ├── __root.tsx             # Root shell, session cache, deferred queue & analytics
│   │   ├── index.tsx              # Main dashboard (Today's classes, isolated ticker & quick mark)
│   │   ├── subjects.tsx           # Subject list & aggregation
│   │   ├── subjects.$subjectId.tsx# Subject detailed breakdown
│   │   ├── timetable.tsx          # Weekly schedule editor with transition-only live slot hook
│   │   ├── calendar.tsx           # Monthly attendance log (future dates: read-only view)
│   │   ├── report.tsx             # Printable PDF attendance summary (term-wide)
│   │   ├── invite.$inviteId.tsx   # Timetable sharing import landing page
│   │   ├── settings.tsx           # Profile, semesters, routines, data import/export
│   │   ├── api/auth/$.ts          # Better Auth HTTP handler catch-all
│   │   └── api/sync.ts            # Background sync endpoint for offline queue
│   ├── router.tsx                 # Router instance with intent preloading & pending timing
│   └── styles.css                 # Tailwind CSS 4 style tokens
├── package.json
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

### Core Tech Stack

| Domain | Technology |
|---|---|
| **Framework** | [TanStack Start](https://tanstack.com/start) with [TanStack Router](https://tanstack.com/router) |
| **View Engine** | [React 19](https://react.dev/) |
| **Styling & UI** | [Tailwind CSS v4](https://tailwindcss.com/), Radix UI Primitives, Lucide Icons |
| **Authentication** | [Better Auth](https://better-auth.com/) (Email/Password, OAuth session tokens) |
| **Database** | Embedded [@electric-sql/pglite](https://pglite.dev/) (Dev/WASM) & [Neon PostgreSQL](https://neon.tech/) (Prod) |
| **Data Fetching** | [TanStack React Query](https://tanstack.com/query) with Server Functions |
| **Date Utilities** | [date-fns](https://date-fns.org/) |
| **Validation** | [Zod](https://zod.dev/) |

---

## Database Schema & Migrations

### Dual-Mode Database Engine (PGLite & Neon)

Rollbook implements an isomorphic `getSql()` interface in `src/lib/db.ts`:
- **When `DATABASE_URL` is unset**: Instantiates `@electric-sql/pglite` in WebAssembly with in-memory persistence. Runs migrations automatically via `import.meta.glob('/migrations/*.sql')`.
- **When `DATABASE_URL` is set**: Connects to Neon Serverless PostgreSQL using `pg.Pool` with connection pooling and normalized parser types (`int8 -> number`, `date -> YYYY-MM-DD string`).

### Data Model & Entities

```sql
-- 1. Student Profiles
CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY,
  student_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  college_name TEXT NOT NULL,
  threshold_percent INTEGER NOT NULL DEFAULT 75,
  avatar_data TEXT,                      -- base64 data-URL ≤ 50 KB
  session TEXT,                          -- e.g. "2025-26" (academic year label)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Terms (Semesters — the top-level academic period grouping)
CREATE TABLE terms (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,                    -- e.g. "Odd Semester 2025-26"
  session TEXT,                          -- e.g. "2025-26"
  start_date DATE,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  classes_over BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Routines (Semesters — the weekly timetable, nested inside a Term)
CREATE TABLE semesters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  term_id TEXT REFERENCES terms(id) ON DELETE SET NULL,  -- parent semester/term
  course_name TEXT NOT NULL,
  semester_name TEXT NOT NULL,           -- the routine's display name
  start_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  classes_over BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Subjects
CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  default_teacher TEXT,
  description TEXT,
  origin_subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL, -- links copies across routines
  closed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Timetable Periods
CREATE TABLE periods (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,          -- 1 (Mon) to 6 (Sat); 0 (Sun) excluded
  period_number INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  teacher_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, semester_id, day_of_week, period_number)
);

-- 6. Daily Attendance Logs
CREATE TABLE attendance (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status TEXT NOT NULL,                  -- 'present' | 'absent' | 'holiday' | 'cancelled'
  UNIQUE (user_id, period_id, date)
);

-- 7. Teacher Credit Grants
CREATE TABLE credit_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  type TEXT NOT NULL,                    -- 'notes' | 'assignment' | 'project' | 'other'
  teacher_name TEXT NOT NULL DEFAULT '',
  granted_on DATE NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Activities (Extracurricular Participation)
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  activity_date DATE NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  credits INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Holidays (Exam / Vacation Mode)
CREATE TABLE holidays (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Shared Routines (Timetable Invites)
CREATE TABLE shared_routines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Subject Teachers (Multiple Faculty per Subject)
CREATE TABLE subject_teachers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. Subject Coursework & Submissions (Non-Credit Tracker)
CREATE TABLE subject_submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                    -- 'assignment' | 'presentation' | 'seminar' | 'viva' | 'lab' | 'project' | 'other'
  topic TEXT NOT NULL,
  submitted_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted', -- 'pending' | 'submitted' | 'reviewed'
  due_on DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## Attendance & Bunk Algorithms

All calculations are encapsulated in pure functional TypeScript inside `src/lib/rollbook/stats.ts`.

### Mathematical Formulations

Given:
- $P$: Present classes count
- $A$: Absent classes count
- $C$: Granted teacher credits
- $H$: Hosted classes $= P + A$
- $r$: Minimum required ratio $= \frac{\text{threshold}}{100}$ (e.g. $0.75$)

#### 1. Attendance Percentages
$$\text{Raw \%} = \frac{P}{H} \times 100$$

$$\text{Effective \%} = \frac{P + C}{H} \times 100$$

#### 2. Credit Deficit / Credits Needed
$$\text{Required Minimum Presence} = \lceil r \times H \rceil$$

$$\text{Credit Needed} = \max(0, \lceil r \times H \rceil - P - C)$$

#### 3. Bunkable Classes ($B$)
When $\text{Credit Needed} = 0$, student is at or above threshold. The number of upcoming classes they can skip without dropping below $r$ is:
$$B = \max\left(0, \left\lfloor \frac{P + C}{r} - H \right\rfloor\right)$$

#### 4. Classes to Attend to Clear Deficit ($N_{\text{attend}}$)
When $\text{Credit Needed} > 0$, student is in attendance shortage. Assuming all consecutive upcoming classes are attended:
$$\frac{P + C + N_{\text{attend}}}{H + N_{\text{attend}}} \ge r \implies N_{\text{attend}} = \left\lceil \frac{r \times H - (P + C)}{1 - r} \right\rceil$$

---

## Authentication & Security

- **Better Auth Framework**: Managed in `src/lib/auth/`. Employs standard JWT/session cookies stored on the first-party origin.
- **Tenant Isolation**: Every database query in `src/lib/rollbook/api.ts` enforces `user_id = $userId` derived from the verified session context (`authMiddleware`).
- **Input Sanitization**: All incoming payload shapes are validated through **Zod** schemas before executing parameterized SQL queries.
- **Password Reset**: Fully wired via Better Auth's built-in forget/reset flow. A time-limited token is emailed via [Resend](https://resend.com); the `/forgot-password` and `/reset-password` routes handle the UI.

## Performance & Architecture Optimizations

- **2-Wave Snapshot Loading**: `getSnapshot` fetches core account/term tables in Wave 1 and term/semester-scoped tables in Wave 2 backed by composite indexes (`semesters_user_term_idx`, `periods_semester_idx`) and Neon pool keep-alive settings (`idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 8_000`).
- **Low-Round-Trip Mutations & Transactions**:
  - `markAttendance` runs in a single atomic SQL statement returning `{ ok: true, id }`, while React Query swaps temporary client IDs in `onSuccess` without triggering a redundant snapshot refetch.
  - `markDayStatus` validates period ownership in one `any()` query and upserts all periods via `unnest()`.
  - Bulk operations (`importSnapshot`, `archiveRoutine`, `importSharedRoutine`, `importRoutineCsv`) execute inside `withTransaction` using chunked parameterized `bulkInsert` for atomic rollback safety.
- **Debounced Query Coalescing & Intent Preloading**: Secondary mutations coalesce snapshot invalidations (`useScheduleInvalidate`, 1500ms window, flushed on tab hide/`pagehide`, skipped offline), and TanStack Router preloads links on hover/focus (`defaultPreload: "intent"`).
- **Client Session Cache & Render Isolation**: `beforeLoad` caches `sessionUser` client-side (reset cleanly on sign-in, sign-out, and account deletion), Today's 30-second ticker is isolated to `<NextClassCard>`, catch-up scanning is memoized, and Timetable's `useCurrentSlot` hook only re-renders on actual period transitions.

## PWA & Offline

Rollbook ships as a **Progressive Web App**:
- A `beforeinstallprompt` banner (`InstallPrompt`) appears automatically in supported browsers, offering one-tap installation to the home screen.
- Once installed it runs in standalone mode (no browser chrome) with the prompt suppressed.
- **Hardened Service Worker (`public/sw.js`)**: Serves hashed Vite `/assets/*` bundles cache-first, caps runtime cache at 60 entries, bypasses cross-origin, `/api/`, and `/_serverFn` calls, applies a 3-second lie-fi network timeout fallback on navigations, replays queued offline marks cleanly after initial paint and on `online`, and purges `rollbook-cache-*` caches on sign-out.
- Avatar images are cached by the browser for 24 hours via `Cache-Control: public, max-age=86400, immutable` on `GET /api/avatar`.

---

## Getting Started & Development

### Prerequisites
- **Node.js**: `v20.x` or higher
- **npm** or **pnpm**

### Environment Variables
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Optional | Connection string for Neon / PostgreSQL. Use Neon's pooled endpoint (`-pooler` hostname) to avoid connection exhaustion on serverless. If omitted, Rollbook runs on embedded in-memory PGLite. |
| `BETTER_AUTH_SECRET` | Required for Auth | Secret signing key for session tokens. |
| `BETTER_AUTH_URL` | Optional | Host URL (default: `http://localhost:8080`). |
| `VITE_AUTH_ENABLED` | Required for Auth | Set to `true` when `DATABASE_URL` is configured. |
| `RESEND_API_KEY` | Required for email | API key from [resend.com](https://resend.com) — enables password reset & welcome emails. |
| `RESEND_FROM_EMAIL` | Optional | Sender address shown on emails (must be a verified domain in Resend). |
| `VAPID_PUBLIC_KEY` | Optional | Required for Web Push Notifications (Daily Summaries). |
| `VAPID_PRIVATE_KEY` | Optional | Required for Web Push Notifications. |

### Installation & Running

```bash
# 1. Install dependencies
npm install

# 2. Run in local development mode (PGLite WASM database auto-bootstraps)
npm run dev

# 3. Access in browser
# http://localhost:8080
```

### Available Scripts

- `npm run dev`: Starts Vite dev server on port 8080 with environment loader.
- `npm run build`: Compiles client & server assets with Vite, runs database migrations.
- `npm run db:migrate`: Executes pending migrations in `migrations/` against configured database.
- `npm run test`: Runs unit tests (Zod schemas, bunk algorithms, auth guards, debounced invalidation) and PGLite integration tests (upserts, single-query/bulk attendance SQL, chunked `bulkInsert`, and transaction rollback).
- `npm run typecheck`: Runs `tsc --noEmit` across TypeScript sources.
- `npm run lint`: Checks styling and code smells with ESLint.

---

## Deployment

Rollbook is designed for frictionless zero-config deployment on **Vercel** or any Node/Docker serverless platform:

1. **Deploy to Vercel**: Connect the repository to Vercel.
2. **Environment Variables**: Add `DATABASE_URL` pointing to your [Neon](https://neon.tech) PostgreSQL instance (always use the pooled connection string containing `-pooler` in the hostname to avoid connection exhaustion on serverless), set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `VITE_AUTH_ENABLED=true`, and `RESEND_API_KEY` for password reset emails. See `.env.example` for the full list.
3. **Build Command**: The default build script (`npm run build`) automatically applies all SQL migrations before completing deployment.

---

### Author

**Mritunjay Kumar Pandey**
🌐 [mritunjaylive.in](https://mritunjaylive.in)
