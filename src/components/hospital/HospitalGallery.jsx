'use client'

import { useCallback, useEffect, useState } from 'react'
import { ImagePlus, Loader2, Trash2, X, ChevronLeft, ChevronRight, Images } from 'lucide-react'
import { toast } from 'sonner'
import { getHospitalMedia, deleteDocument } from '@/actions/documents'
import { uploadFile, IMAGE_ACCEPT, getScopeLimit } from '@/lib/uploads/client'
import { cn } from '@/lib/utils'

// Kept modest: storage is the R2 free tier (10 GB) shared by every hospital.
const MAX_PHOTOS = 15

/**
 * A hospital's photo gallery (building, wards, equipment...).
 *
 * `canEdit` (hospital admins) adds upload and delete. Everyone else -- staff,
 * and patients browsing their hospitals -- gets the same grid read-only.
 * Photos save the moment they upload; there is no separate Save step.
 */
export function HospitalGallery({ hospitalId, canEdit = false, compact = false, emptyText, hideWhenEmpty = false }) {
  const [photos, setPhotos] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(null) // { done, total } | null
  const [viewer, setViewer] = useState(null) // index | null

  const load = useCallback(async () => {
    if (!hospitalId) return
    try {
      setPhotos(await getHospitalMedia(hospitalId))
    } catch (error) {
      console.error(error)
    } finally {
      setLoading(false)
    }
  }, [hospitalId])

  useEffect(() => {
    load()
  }, [load])

  const onPick = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return

    const room = MAX_PHOTOS - photos.length
    if (room <= 0) {
      toast.error(`A gallery can hold up to ${MAX_PHOTOS} photos. Remove some first.`)
      return
    }
    const batch = files.slice(0, room)
    if (batch.length < files.length) {
      toast.message(`Only the first ${batch.length} were added (limit ${MAX_PHOTOS} photos).`)
    }

    let failed = 0
    setUploading({ done: 0, total: batch.length })
    for (const [i, file] of batch.entries()) {
      const res = await uploadFile(file, {
        scope: 'hospital_media',
        hospitalId,
        documentType: 'gallery',
        // Shown at most ~1400px wide (full-screen viewer); WebP ~150-300 KB.
        resize: { maxSide: 1400, quality: 0.8, type: 'image/webp' },
      })
      if (!res.success) {
        failed++
        toast.error(`${file.name}: ${res.error}`)
      }
      setUploading({ done: i + 1, total: batch.length })
    }
    setUploading(null)
    if (failed < batch.length) {
      toast.success(`${batch.length - failed} photo${batch.length - failed === 1 ? '' : 's'} added`)
    }
    load()
  }

  const onDelete = async (photo) => {
    if (!window.confirm('Remove this photo from the gallery?')) return
    const res = await deleteDocument(photo.id)
    if (!res.success) {
      toast.error(res.error)
      return
    }
    setPhotos((list) => list.filter((p) => p.id !== photo.id))
    setViewer(null)
    toast.success('Photo removed')
  }

  if (hideWhenEmpty && !canEdit && (loading || photos.length === 0)) return null

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading photos…
      </div>
    )
  }

  return (
    <div>
      {canEdit && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <label
            className={cn(
              'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:border-brand-blue hover:text-brand-blue',
              uploading && 'pointer-events-none opacity-50'
            )}
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
            {uploading ? `Uploading ${uploading.done + 1 > uploading.total ? uploading.total : uploading.done + 1} of ${uploading.total}…` : 'Add photos'}
            <input type="file" accept={IMAGE_ACCEPT} multiple className="hidden" onChange={onPick} disabled={Boolean(uploading)} />
          </label>
          <span className="text-xs text-slate-500">
            {photos.length}/{MAX_PHOTOS} · JPG, PNG or WebP · max {getScopeLimit('hospital_media').label} each. Patients see these when they view your hospital.
          </span>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-8 text-center text-slate-400">
          <Images className="h-6 w-6" />
          <p className="text-sm">{emptyText || (canEdit ? 'No photos yet. Add photos of your building, wards and facilities.' : 'No photos yet.')}</p>
        </div>
      ) : (
        <div className={cn('grid gap-2 sm:gap-3', compact ? 'grid-cols-4 sm:grid-cols-6' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4')}>
          {photos.map((photo, i) => (
            <div key={photo.id} className="group relative aspect-[4/3] overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
              <button type="button" onClick={() => setViewer(i)} className="h-full w-full" aria-label="View photo">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 URL */}
                <img src={photo.url} alt={photo.title || ''} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.02]" />
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onDelete(photo)}
                  className="absolute right-1.5 top-1.5 rounded-md bg-white/90 p-1.5 text-slate-600 opacity-100 shadow-sm transition hover:text-rose-600 sm:opacity-0 sm:group-hover:opacity-100"
                  aria-label="Remove photo"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {viewer !== null && photos[viewer] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setViewer(null)}>
          <button type="button" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
          {photos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setViewer((viewer - 1 + photos.length) % photos.length) }}
                className="absolute left-3 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
                aria-label="Previous photo"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setViewer((viewer + 1) % photos.length) }}
                className="absolute right-3 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
                aria-label="Next photo"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 URL */}
          <img
            src={photos[viewer].url}
            alt=""
            className="max-h-[85vh] max-w-full rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  )
}
