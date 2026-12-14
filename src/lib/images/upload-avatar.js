'use client'

import { uploadFile, IMAGE_TYPES, IMAGE_ACCEPT } from '@/lib/uploads/client'

/**
 * Profile-picture upload, shared by every profile page.
 *
 * The photo is cropped to a centred square and scaled down to 256px in the
 * browser before it is sent: sharp at every size an avatar is drawn in this
 * app, and around 10-20 KB.
 */

export const AVATAR_ACCEPT = IMAGE_ACCEPT

/**
 * Resize, upload to R2, and point the profile at it.
 * Resolves to { success: true, url } or { success: false, error }.
 */
export async function uploadAvatar(file) {
  if (!IMAGE_TYPES.includes(file.type)) {
    return { success: false, error: 'Please choose a JPG, PNG or WebP image.' }
  }
  const res = await uploadFile(file, {
    scope: 'avatar',
    // Drawn at most 64px (128px on retina): 256px is plenty, ~10-20 KB.
    resize: { maxSide: 256, square: true, quality: 0.82, type: 'image/webp' },
  })
  if (!res.success) return { success: false, error: res.error || 'Could not upload that image.' }
  return { success: true, url: res.avatarUrl }
}
