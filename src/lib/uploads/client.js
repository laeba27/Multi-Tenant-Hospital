'use client'

import { uploadDocument } from '@/actions/documents'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, getScopeLimit } from './limits'

/**
 * Browser-side upload for every surface (avatar, gallery, logo, prescriptions,
 * lab reports).
 *
 * Photos are shrunk before they leave the device: a phone photo is 3-8 MB, and
 * at 2000px it is still perfectly legible (a lab report, a handwritten
 * prescription) at ~300-900 KB. The size limit (MAX_UPLOAD_BYTES) applies to
 * what is uploaded, so it is checked AFTER shrinking -- a big photo is fine, a
 * big PDF is not. The server checks again on the real bytes.
 */

export { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, getScopeLimit }
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const DOCUMENT_ACCEPT = [...IMAGE_TYPES, 'application/pdf'].join(',')
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',')

// Decoding a huge image can freeze a phone; nothing sensible is this big.
const MAX_IMAGE_INPUT = 40 * 1024 * 1024

async function decode(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    return new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        URL.revokeObjectURL(url)
        resolve(img)
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('That image could not be read. Please try a different photo.'))
      }
      img.src = url
    })
  }
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * Scale an image down so its longer side is at most `maxSide` (never up).
 * `square: true` centre-crops to a square first (avatars).
 * Returns a new File, or the original if it is already small enough.
 */
export async function resizeImage(file, { maxSide = 2000, square = false, quality = 0.82, type = 'image/webp' } = {}) {
  if (!IMAGE_TYPES.includes(file.type)) return file
  const source = await decode(file)

  const w = source.width
  const h = source.height
  const sw = square ? Math.min(w, h) : w
  const sh = square ? Math.min(w, h) : h
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const ow = Math.round(sw * scale)
  const oh = Math.round(sh * scale)

  // Already tiny and not being cropped or scaled: re-encoding wouldn't save
  // anything worth the quality loss.
  if (!square && scale === 1 && file.size < 200 * 1024) {
    source.close?.()
    return file
  }

  const canvas = document.createElement('canvas')
  canvas.width = ow
  canvas.height = oh
  const ctx = canvas.getContext('2d')
  // JPEG has no transparency: paint white so a transparent PNG logo doesn't go black.
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, ow, oh)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, ow, oh)
  source.close?.()

  let blob = await toBlob(canvas, type, quality)
  // Browsers that can't encode the requested type silently return PNG.
  if (!blob || blob.type !== type) blob = await toBlob(canvas, 'image/jpeg', quality)
  if (!blob) throw new Error('That image could not be processed.')

  const ext = { 'image/webp': 'webp', 'image/png': 'png' }[blob.type] || 'jpg'
  const base = (file.name || 'image').replace(/\.[^.]+$/, '')
  return new File([blob], `${base}.${ext}`, { type: blob.type })
}

/**
 * The file that would actually be uploaded, or { error } if it can't be made
 * to fit. Images are shrunk; if the result is still over the limit (a very
 * detailed photo), they are shrunk once more, harder, before giving up.
 *
 * `scope` is optional — when provided, the per-scope limit from SCOPE_LIMITS
 * is used instead of the global MAX_UPLOAD_BYTES.
 */
export async function prepareUpload(file, resize = {}, scope) {
  if (!file || file.size === 0) return { error: 'That file is empty.' }

  const { maxBytes, label } = scope ? getScopeLimit(scope) : { maxBytes: MAX_UPLOAD_BYTES, label: MAX_UPLOAD_LABEL }

  if (!IMAGE_TYPES.includes(file.type)) {
    if (file.type === 'application/pdf' && file.size > maxBytes) {
      return {
        error: `"${file.name}" is ${formatBytes(file.size)}; PDFs can be at most ${label}. Upload a photo of each page instead -- photos are compressed automatically.`,
      }
    }
    if (file.size > maxBytes) {
      return { error: `"${file.name}" is too large. Maximum ${label}.` }
    }
    return { file }
  }

  if (file.size > MAX_IMAGE_INPUT) {
    return { error: `"${file.name}" is too large to process. Please choose a smaller photo.` }
  }
  if (resize === false) {
    return file.size > maxBytes
      ? { error: `"${file.name}" is too large. Maximum ${label}.` }
      : { file }
  }

  try {
    let out = await resizeImage(file, resize)
    if (out.size > maxBytes) {
      out = await resizeImage(file, {
        ...resize,
        maxSide: Math.round((resize.maxSide || 2000) * 0.75),
        quality: 0.72,
        type: resize.type === 'image/png' ? 'image/webp' : resize.type,
      })
    }
    if (out.size > maxBytes) {
      return { error: `"${file.name}" is still over ${label} after compressing. Please choose a smaller photo.` }
    }
    return { file: out }
  } catch (error) {
    return { error: error.message }
  }
}

/**
 * Upload one file. `resize` is passed to resizeImage for images (false to send
 * the original). Resolves to the server's result:
 *   { success, document, avatarUrl?, logoUrl? } or { success: false, error }.
 */
export async function uploadFile(
  file,
  { scope, hospitalId, patientId, title, description, documentType, appointmentId, resize = {} } = {}
) {
  const prepared = await prepareUpload(file, resize, scope)
  if (prepared.error) return { success: false, error: prepared.error }

  const form = new FormData()
  form.append('file', prepared.file)
  form.append('scope', scope)
  if (hospitalId) form.append('hospitalId', hospitalId)
  if (patientId) form.append('patientId', patientId)
  for (const [k, v] of Object.entries({ title, description, documentType, appointmentId })) {
    if (v) form.append(k, v)
  }
  return uploadDocument(form)
}

export function formatBytes(n) {
  if (!n) return ''
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
