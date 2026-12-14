'use client'

import { uploadDocument, startDirectUpload, finishDirectUpload } from '@/actions/documents'

/**
 * Browser-side upload for every surface (gallery, logo, prescriptions, lab
 * reports). Two jobs:
 *
 *  1. Shrink photos before they leave the device. A phone photo is 3-8 MB; at
 *     2000px it is still perfectly legible (a lab report, a handwritten
 *     prescription) and ~300-600 KB.
 *  2. Pick the route. Small files go through a server action. Anything bigger
 *     goes straight to R2 on a signed URL, because Vercel rejects request
 *     bodies over 4.5 MB -- that path needs a CORS rule on the bucket.
 */

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const DOCUMENT_ACCEPT = [...IMAGE_TYPES, 'application/pdf'].join(',')
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',')

// Under Next's server-action body limit (set to 4 MB in next.config.mjs) with
// room for the multipart envelope.
const SERVER_ACTION_MAX = 3.5 * 1024 * 1024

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
export async function resizeImage(file, { maxSide = 2000, square = false, quality = 0.85, type = 'image/jpeg' } = {}) {
  if (!IMAGE_TYPES.includes(file.type)) return file
  const source = await decode(file)

  const w = source.width
  const h = source.height
  const sw = square ? Math.min(w, h) : w
  const sh = square ? Math.min(w, h) : h
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const ow = Math.round(sw * scale)
  const oh = Math.round(sh * scale)

  // Already small and not being cropped: keep the original bytes.
  if (!square && scale === 1 && file.size < 1024 * 1024) {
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
 * Upload one file. `resize` is passed to resizeImage for images (false to send
 * the original). Resolves to the server's result:
 *   { success, document, avatarUrl?, logoUrl? } or { success: false, error }.
 */
export async function uploadFile(
  file,
  { scope, hospitalId, patientId, title, description, documentType, appointmentId, resize = {} } = {}
) {
  let prepared = file
  if (resize !== false && IMAGE_TYPES.includes(file.type)) {
    try {
      prepared = await resizeImage(file, resize)
    } catch (error) {
      return { success: false, error: error.message }
    }
  }

  const meta = { title, description, documentType, appointmentId }

  if (prepared.size <= SERVER_ACTION_MAX) {
    const form = new FormData()
    form.append('file', prepared)
    form.append('scope', scope)
    if (hospitalId) form.append('hospitalId', hospitalId)
    if (patientId) form.append('patientId', patientId)
    for (const [k, v] of Object.entries(meta)) if (v) form.append(k, v)
    return uploadDocument(form)
  }

  // Large file: straight to R2.
  const start = await startDirectUpload({
    scope,
    hospitalId: hospitalId || null,
    patientId: patientId || null,
    mimeType: prepared.type,
    sizeBytes: prepared.size,
    fileName: prepared.name,
  })
  if (!start.success) return start

  try {
    const res = await fetch(start.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': prepared.type },
      body: prepared,
    })
    if (!res.ok) throw new Error(`R2 responded ${res.status}`)
  } catch (error) {
    // A TypeError here is almost always the bucket's CORS policy missing this
    // site's origin.
    console.error('Direct upload to R2 failed (check the bucket CORS policy):', error)
    return {
      success: false,
      error: 'This file is too large to upload right now. Try a smaller file, or a photo instead of a scan.',
    }
  }

  return finishDirectUpload(start.ticket, meta)
}

export function formatBytes(n) {
  if (!n) return ''
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
