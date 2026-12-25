/**
 * Per-scope upload size limits, shared by the browser (to fail fast with a
 * helpful message) and the server (which enforces them on the real bytes).
 *
 * Applied to what is STORED. Photos are shrunk in the browser first, so a 6 MB
 * phone photo lands well under this; only a PDF, which can't be shrunk, has to
 * be under the limit as picked.
 *
 * Keep every limit inside one server-action request (body limit in
 * next.config.mjs, Vercel's 4.5 MB cap), so no direct-to-R2 path or bucket
 * CORS rule is needed. Raising any past ~3.5 MB would need both back.
 */

const KB = 1024
const MB = 1024 * 1024

export const SCOPE_LIMITS = {
  avatar:          { maxBytes: 500 * KB, label: '500 KB' },
  hospital_media:  { maxBytes: 2 * MB,   label: '2 MB' },
  notice_media:    { maxBytes: 1 * MB,   label: '1 MB' },
  prescription:    { maxBytes: 2 * MB,   label: '2 MB' },
  medical_report:  { maxBytes: 2 * MB,   label: '2 MB' },
}

export function getScopeLimit(scope) {
  return SCOPE_LIMITS[scope] || { maxBytes: 2 * MB, label: '2 MB' }
}

// Legacy exports — still used in places that don't know their scope yet.
export const MAX_UPLOAD_BYTES = 2 * MB
export const MAX_UPLOAD_LABEL = '2 MB'
