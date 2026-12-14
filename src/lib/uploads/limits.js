/**
 * The upload size limit, shared by the browser (to fail fast with a helpful
 * message) and the server (which enforces it on the real bytes).
 *
 * Applied to what is STORED. Photos are shrunk in the browser first, so a 6 MB
 * phone photo lands well under this; only a PDF, which can't be shrunk, has to
 * be under the limit as picked.
 *
 * 2 MB also keeps every upload inside one server-action request (body limit in
 * next.config.mjs, Vercel's 4.5 MB cap), so no direct-to-R2 path or bucket
 * CORS rule is needed. Raising it past ~3.5 MB would need both back.
 */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

export const MAX_UPLOAD_LABEL = '2 MB'
