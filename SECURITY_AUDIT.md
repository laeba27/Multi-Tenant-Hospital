# Security Audit Report

**Hospital Management System** · Audited 24 Dec 2026 · Next.js + Supabase + R2

| Severity | Count | Status |
|----------|-------|--------|
| Critical | 6 | **All 6 FIXED** |
| High | 5 | Fix before launch |
| Medium | 7 | Plan to fix soon |
| Low | 5 | Good to fix |

> **Update 24 Dec 2026:** All 6 critical issues have been fixed. High-severity issues remain open.

---

## Critical — Immediate action required

### C1. ~~Mass assignment — Profile update accepts arbitrary fields~~ ✅ FIXED
- **File:** `src/app/api/profile/update/route.js`
- **Fix applied:** Replaced object spread with explicit allowlists for both profile (`name, mobile, status`) and hospital fields. Error messages no longer leak internals.

### C2. ~~No auth check on rescheduleAppointment & deleteAppointment~~ ✅ FIXED
- **File:** `src/actions/appointments.js`
- **Fix applied:** Both functions now verify auth, look up the appointment's hospital_id, and call `requireDeskStaff(hospital_id)` before proceeding.

### C3. ~~No auth check on updateStaffStatus, updateStaff, deleteStaff~~ ✅ FIXED
- **File:** `src/actions/staff.js`
- **Fix applied:** All three functions now verify the caller is `hospital_admin` and their `hospital_id` matches the target staff member's hospital.

### C4. ~~AI Prescribe endpoint has no authentication~~ ✅ FIXED
- **Fix applied:** Entire AI Prescribe feature removed per owner's decision. Deleted: `src/app/api/ai/prescribe/`, `src/app/dashboard/doctor/ai/`, `src/components/ai/AiPrescribePanel.jsx`, `src/lib/ai/extraction.js`, and the AI Assist button from AppointmentDetailsView.

### C5. ~~IDOR — /api/patients returns any hospital's patients~~ ✅ FIXED
- **Files:** `src/app/api/patients/route.js`, `src/app/api/patients/[id]/route.js`, `src/app/api/patients/search/route.js`
- **Fix applied:** All three routes now use `createClient()` (RLS-enforced), derive `hospital_id` from the caller's profile, verify role, and never accept `hospital_id` from query params. Error messages no longer leak internals.

### C6. ~~No rate limiting on any auth endpoint~~ ✅ FIXED
- **Files:** `src/lib/rate-limit.js` (new), all 4 auth routes
- **Fix applied:** Added in-memory sliding-window rate limiter. Applied to: forgot-password (5/min/IP), register (5/hour/IP), reset-password (5/min/IP), reset-password-token (5/min/IP). Returns 429 with Retry-After header when exceeded.

---

## High — Fix before launch

### H1. PostgREST filter injection in searchPatients
- **File:** `src/actions/patients.js:1631-1632`
- **Issue:** User input `query` is interpolated directly into a `.or()` filter string: `` `id.ilike.%${query}%,...` ``. PostgREST parses commas and parentheses as grammar. A crafted input like `%,role.eq.super_admin)` can inject extra filter clauses and potentially extract data from other columns. The newer `searchPatientForHospital` has a `safe()` sanitizer — but this older function does not.
- **Fix:** Apply the same `safe()` function (strip `(),`) to `query` before interpolating, or switch to individual `.ilike()` builder calls which are parameter-safe.

### H2. Password reset tokens are replayable
- **File:** `src/app/api/auth/reset-password-token/route.js:28-65`
- **Issue:** The JWT reset token is verified and the password is changed, but the token is never invalidated. Until it expires (1 hour), the same token can be used repeatedly to set arbitrary passwords. If intercepted, the attacker has a full hour of access.
- **Fix:** Store a one-time nonce (or the token's `jti`) in the DB when generating; mark it consumed on first use; reject reuse.

### H3. Stored XSS via dangerouslySetInnerHTML in prescriptions
- **File:** `src/components/prescriptions/AppointmentCustomPrescriptionComposer.jsx:1942, 1993`
- **Issue:** Prescription HTML is built by `buildPrescriptionHtml()` and rendered via `dangerouslySetInnerHTML`. The `esc()` helper escapes `&<>` but **not quotes** (`"` or `'`). Values interpolated into HTML attributes (like `src="${esc(...)}"`) can break out with `" onload="alert(1)`. Patient names, drug names, and clinical summaries from the DB are all vectors.
- **Fix:** Add `"` → `&quot;` and `'` → `&#39;` to the `esc()` function. Consider running the final HTML through DOMPurify before rendering.

### H4. Exported server-action utilities leak data (invoices.js)
- **File:** `src/actions/invoices.js:39-99`
- **Issue:** `getPatientDetails`, `getDoctorDetails`, `getHospitalDetails` use `createAdminClient()` with no auth. Being `export async function` in a `'use server'` module makes them publicly callable server actions. Anyone can call `getPatientDetails(anyId)` and get full patient + profile data.
- **Fix:** Make them non-exported private functions (remove `export`), or add auth checks. Use the RLS-enforced client where possible.

### H5. No security headers (CSP, X-Frame-Options, HSTS)
- **File:** `next.config.mjs`
- **Issue:** No security headers configured. No Content-Security-Policy (XSS mitigation), no X-Frame-Options (clickjacking), no HSTS (HTTPS enforcement), no Referrer-Policy. The app can be iframed by any site.
- **Fix:** Add a `headers()` block in `next.config.mjs`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=31536000`, and a restrictive CSP.

---

## Medium — Plan to fix soon

### M1. Middleware does not cover /api/* routes
- **File:** `middleware.js` (matcher line)
- **Issue:** The middleware matcher is `['/dashboard/:path*', '/auth/:path*']`. All `/api/*` routes are excluded — each must check auth individually, and at least one (C4) doesn't.
- **Fix:** Extend the matcher to include `/api/:path*` (excluding public routes like register, hospital-qr, hospital-logo), or systematically audit every API route.

### M2. createAdminClient may not reliably bypass RLS
- **File:** `src/lib/supabase/server.js:72-94`
- **Issue:** `createAdminClient()` passes cookies to `createServerClient` with the service-role key. When a user session exists in cookies, supabase-js may send the user's access token in preference to the key, meaning it acts as the user, not as admin. Code that expects service-role privileges may silently fail or be inconsistently enforced.
- **Fix:** Use `createServiceRoleClient()` (no cookie reading) wherever true admin access is needed, then verify ownership/role in application code.

### M3. Inconsistent password minimum length
- **Files:** Registration (6 chars), reset-password (8 chars), changeMyPassword (6 chars), staff invite (8 chars)
- **Issue:** Inconsistent minimums and no complexity requirements anywhere. Patient temp passwords are their phone number.
- **Fix:** Standardize to 8 characters minimum everywhere, server-side. Add basic complexity (at least one letter + one digit).

### M4. Internal error messages exposed to clients
- **Files:** `src/app/api/patients/route.js`, `profile/update`, `ai/prescribe`, `hospital/departments-doctors`
- **Issue:** Raw `error.message` from Supabase/Postgres is returned in JSON error responses. This can leak table names, column names, constraint names, and query structure to attackers.
- **Fix:** Return generic error messages to the client. Log the real error server-side only.

### M5. Staff invite tokens are reusable (7-day window)
- **File:** `src/lib/utils/jwt.js:43`
- **Issue:** Staff invite tokens are valid for 7 days with no single-use tracking. If an invite email is intercepted, the attacker has a full week to claim the staff account.
- **Fix:** Reduce to 48 hours and add single-use tracking in the DB.

### M6. Sign-in flow leaks account existence
- **File:** `src/app/auth/sign-in/page.js:57-78`
- **Issue:** The sign-in first queries profiles by `registration_no` then shows "Registration number not found" if missing, vs a different error for wrong password. This lets attackers enumerate valid registration numbers.
- **Fix:** Return a generic "Invalid credentials" for both cases.

### M7. Hospital departments-doctors API has no auth
- **File:** `src/app/api/hospital/departments-doctors/route.js:18`
- **Issue:** GET returns all doctors (names, schedules, consultation fees, specializations) for any hospital with no auth required. While some of this is semi-public in the booking flow, fees and schedules are business-sensitive.
- **Fix:** Add a session check. For the patient booking flow, consider a lighter public response that omits fees and internal schedules.

---

## Low — Good to fix

### L1. Predictable appointment and invoice IDs
- **File:** `src/actions/appointments.js:489`, `src/actions/invoices.js:116`
- **Issue:** `APT${Math.floor(100000 + Math.random() * 900000)}` — only 900K possible values using non-cryptographic `Math.random()`. Same for invoice IDs. Collision risk grows with volume; IDs are guessable.
- **Fix:** Use `crypto.randomInt(100000, 1000000)` or `crypto.randomUUID()`.

### L2. Sensitive data in production logs
- **File:** `src/app/api/auth/verify-staff-invite/route.js:31-131`, `src/actions/staff.js:191,402,455,530`
- **Issue:** `console.log` statements print email addresses, user IDs, token payloads, and staff IDs. On Vercel these persist in function logs visible to anyone with project access.
- **Fix:** Remove or gate behind `process.env.NODE_ENV === 'development'`.

### L3. Unnecessary admin client usage (least privilege)
- **Files:** `src/actions/schedules.js`, `src/actions/issues.js`, and others
- **Issue:** Multiple server actions use `createAdminClient()` for routine reads/writes that could use the RLS-enforced `createClient()`. This increases blast radius if any vulnerability is found.
- **Fix:** Audit each use; switch to `createClient()` wherever the action reads/writes only the caller's own hospital's data.

### L4. No .env.example file
- **File:** Project root
- **Issue:** No `.env.example` documenting required environment variables. New developers may miss setting `JWT_SECRET`, `CRON_SECRET`, R2 credentials, etc.
- **Fix:** Create a `.env.example` listing all required variables with placeholder values.

### L5. dotenv in production dependencies
- **File:** `package.json`
- **Issue:** `dotenv` is a runtime dependency. In a Next.js project deployed to Vercel, env vars are injected by the platform; `dotenv` is only needed for local dev.
- **Fix:** Move `dotenv` to `devDependencies`.

---

## What's already done well

- **.env files are gitignored** — secrets are not in version control
- **JWT secret loaded from environment** with `server-only` import guard
- **Middleware role-checks are solid** — covers /dashboard/*, checks role, hospital access, suspended status, patient onboarding flow
- **OTP has per-code attempt limits** (5 max) with hashed storage
- **R2 storage keys use randomUUID** — no path traversal possible
- **No command injection vectors** — no exec/spawn/child_process usage
- **File upload validation** — MIME types, size limits, and scope rules enforced server-side
- **Patient self-service actions verify ownership** — claimPayment, cancelMyAppointmentRequest check the caller owns the resource
- **Sensitive patient helpers (booking, claim) use secure patterns** — server-side pricing, session-derived identity
- **Avatar/logo/QR routes validate IDs** with regex before querying
