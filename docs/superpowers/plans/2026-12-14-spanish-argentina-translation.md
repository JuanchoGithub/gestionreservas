# Argentine Spanish Translation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Translate every user-facing surface of GestionReservas into natural Spanish for Argentina (`es-AR`).

**Architecture:** Keep the existing single-locale application structure and translate copy in place rather than introducing locale routing or a dependency. Centralize the locale identifier in a small module so HTML metadata and all `Intl` formatters consistently use `es-AR`; preserve protocol-level identifiers and upstream data while translating dashboard copy, validation feedback, alerts, and generated calendar labels.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Vitest, built-in `Intl` APIs.

**Spec:** User request: “Translate the app to Spanish argentina please.”

## Global Constraints

- Use the `es-AR` locale and natural Argentine Spanish, including voseo in direct instructions.
- Do not add locale-prefixed routes or a translation dependency; the requested result is a Spanish-only app.
- Do not translate user-entered property names, guest names, upstream summaries, machine-readable API status values, database values, or internal log keys.
- Keep date semantics and all sync/echo-detection behavior unchanged.
- Update tests that pin translated date and calendar output.

## Review Focus

- Longer Spanish labels must not break cards, table headers, buttons, or calendar bars.
- Date labels and relative times must use `es-AR` consistently.
- Redirect-based validation errors must be URL-safe and remain readable after decoding.
- Echo detection must continue recognizing both platform names and unavailable blocks after feed-label translation.
- Existing stored English manual-block summaries remain data and are not rewritten.

---

### Task 1: Locale and date formatting

**Files:**
- Create: `src/lib/i18n.ts`
- Modify: `src/lib/dates.ts`
- Modify: `tests/dates.test.ts`

**Interfaces:**
- Produces: `APP_LOCALE: "es-AR"` and Spanish date/relative-time formatter output.

- [x] **Step 1: Add failing Spanish date-format assertions**
- [x] **Step 2: Run `npm test -- tests/dates.test.ts` and verify the assertions fail**
- [x] **Step 3: Implement `APP_LOCALE` and Spanish date helpers**
- [x] **Step 4: Run `npm test -- tests/dates.test.ts` and verify it passes**

### Task 2: Dashboard and authentication UI

**Files:**
- Modify: `src/app/layout.tsx`
- Modify: `src/app/login/page.tsx`
- Modify: `src/app/(dashboard)/layout.tsx`
- Modify: `src/app/(dashboard)/page.tsx`
- Modify: `src/components/calendar.tsx`
- Modify: `src/components/copy-field.tsx`
- Modify: `src/components/submit-button.tsx`

**Interfaces:**
- Consumes: `APP_LOCALE` and Spanish date helpers.
- Produces: Spanish metadata, navigation, forms, states, labels, and calendar legends.

- [x] **Step 1: Translate all visible dashboard and authentication copy**
- [x] **Step 2: Translate calendar source labels, weekdays, night counts, and legend**
- [x] **Step 3: Translate client-side button states and accessible labels**
- [x] **Step 4: Run type checking and tests**

### Task 3: Property management UI

**Files:**
- Modify: `src/app/(dashboard)/properties/[id]/page.tsx`
- Modify: `src/app/actions.ts`
- Modify: `scripts/seed.ts`

**Interfaces:**
- Produces: Spanish notices, conflict explanations, feed controls, manual blocks, settings, sync history, echo review, and URL-safe validation errors.

- [x] **Step 1: Translate property status, notice, conflict, and calendar copy**
- [x] **Step 2: Translate feed, manual-block, settings, and sync-history copy**
- [x] **Step 3: Translate mirrored-block review and danger-zone copy**
- [x] **Step 4: Translate server-action validation messages and URL encode them safely**
- [x] **Step 5: Run type checking and tests**

### Task 4: Operational alerts and calendar feeds

**Files:**
- Modify: `src/lib/notify.ts`
- Modify: `src/lib/sync.ts`
- Modify: `src/lib/ics/fetch.ts`
- Modify: `src/lib/feed.ts`
- Modify: `src/lib/ics/generate.ts`
- Modify: `tests/ics.test.ts`
- Modify: `tests/sync.integration.test.ts`

**Interfaces:**
- Produces: Spanish Telegram/console alerts and Spanish public calendar labels.

- [x] **Step 1: Update failing feed-label expectations to Spanish**
- [x] **Step 2: Translate generated feed summaries, calendar names, and producer language**
- [x] **Step 3: Translate operational alert titles, lines, and dashboard link labels**
- [x] **Step 4: Verify echo detection and feed round-trip tests still pass**

### Task 5: Final verification

**Files:**
- Review all modified files only.

**Interfaces:**
- Consumes: all completed translation tasks.
- Produces: a verified Spanish-only application.

- [x] **Step 1: Run `npm run typecheck`**
- [x] **Step 2: Run `npm test`**
- [x] **Step 3: Run `npm run build`**
- [x] **Step 4: Search source files for leftover visible English copy**
- [x] **Step 5: Review the dashboard at desktop and mobile widths for overflow**
