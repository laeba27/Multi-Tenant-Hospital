'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Camera, FileText, Loader2, Upload, X, ExternalLink, Download, ImageIcon, AlertTriangle, ArrowUp, ArrowDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { issueUploadedPrescription } from '@/actions/prescriptions'
import { uploadFile, DOCUMENT_ACCEPT, formatBytes, getScopeLimit } from '@/lib/uploads/client'
import { cn } from '@/lib/utils'

const MAX_FILES = 10

/** "Written" / "Uploaded" chip, used wherever a prescription is listed. */
export function RxSourceBadge({ source, className }) {
  if (!source) return null
  const upload = source === 'upload'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        upload ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-slate-200 bg-slate-50 text-slate-600',
        className
      )}
      title={upload ? 'Uploaded as a photo or scan by the doctor' : 'Written in the prescription form'}
    >
      {upload ? <Camera className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
      {upload ? 'Uploaded' : 'Written'}
    </span>
  )
}

/** The pages of an uploaded prescription: images inline, PDFs embedded. */
export function UploadedPrescriptionFiles({ files = [] }) {
  if (!files.length) {
    return <p className="py-6 text-center text-sm text-slate-400">The files for this prescription are no longer available.</p>
  }
  return (
    <div className="space-y-4">
      {files.map((f, i) => (
        <figure key={f.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <figcaption className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span className="truncate">
              {files.length > 1 && <strong className="mr-1.5">Page {i + 1}</strong>}
              {f.fileName}
              {f.sizeBytes ? <span className="ml-1.5 text-slate-400">· {formatBytes(f.sizeBytes)}</span> : null}
            </span>
            <a href={f.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-medium text-blue-700 hover:underline">
              <ExternalLink className="h-3.5 w-3.5" /> Open
            </a>
          </figcaption>
          {f.mimeType === 'application/pdf' ? (
            <iframe src={f.url} title={f.fileName} className="h-[70vh] w-full bg-white" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- signed R2 URL
            <img src={f.url} alt={`Prescription page ${i + 1}`} className="mx-auto block max-h-[80vh] w-auto max-w-full object-contain" />
          )}
        </figure>
      ))}
    </div>
  )
}

/**
 * Full-screen view of an uploaded prescription -- the counterpart of
 * PrescriptionPreviewModal for prescriptions that were photographed/scanned.
 * `doc` is the result of get(My|Doctor)PrescriptionDocument with source 'upload'.
 */
export function UploadedPrescriptionModal({ doc, onClose, title = 'Prescription' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const issued = doc?.issuedAt
    ? new Date(doc.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
    : null

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-slate-50 shadow-xl sm:h-auto sm:max-h-[92vh] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">{title}</h2>
              <RxSourceBadge source="upload" />
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {[doc?.doctor?.name && `Dr. ${doc.doctor.name}`, doc?.hospital?.name, issued].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
          {(doc?.note || doc?.followUpDate) && (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">
              {doc.note && <p className="whitespace-pre-wrap text-slate-700">{doc.note}</p>}
              {doc.followUpDate && (
                <p className={cn('text-slate-600', doc.note && 'mt-1.5')}>
                  <span className="text-slate-500">Follow-up:</span>{' '}
                  <strong>{new Date(doc.followUpDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong>
                </p>
              )}
            </div>
          )}
          <UploadedPrescriptionFiles files={doc?.files || []} />
        </div>

        {doc?.files?.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3">
            {doc.files.map((f, i) => (
              <Button key={f.id} asChild variant="outline" size="sm">
                <a href={f.url} target="_blank" rel="noreferrer" download={f.fileName}>
                  <Download className="h-4 w-4" />
                  {doc.files.length > 1 ? `Page ${i + 1}` : 'Download'}
                </a>
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Doctor: issue this appointment's prescription by uploading a photo, scan or
 * PDF instead of filling in the form.
 */
export function UploadPrescriptionPanel({
  appointmentId,
  patientId,
  hospitalId,
  existingSource = null, // 'written' | 'upload' | null
  existingUpload = null, // { files, followUpDate, note }
}) {
  const router = useRouter()
  const [picked, setPicked] = useState([]) // [{ file, preview }]
  const [followUpDate, setFollowUpDate] = useState(existingUpload?.followUpDate || '')
  const [note, setNote] = useState(existingUpload?.note || '')
  const [busy, setBusy] = useState(null) // progress text | null
  const [replacing, setReplacing] = useState(false)

  // Release object URLs when the picks change or the panel unmounts.
  useEffect(() => () => picked.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)), [picked])

  const showPicker = !existingUpload || replacing

  const onPick = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    const room = MAX_FILES - picked.length
    if (files.length > room) toast.message(`Up to ${MAX_FILES} files per prescription.`)
    const next = files.slice(0, Math.max(0, room)).map((file) => ({
      file,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }))
    setPicked((list) => [...list, ...next])
  }

  const move = (i, dir) =>
    setPicked((list) => {
      const j = i + dir
      if (j < 0 || j >= list.length) return list
      const copy = list.slice()
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
      return copy
    })

  const remove = (i) => setPicked((list) => list.filter((_, k) => k !== i))

  const issue = async () => {
    if (!picked.length) {
      toast.error('Add a photo or PDF of the prescription first')
      return
    }
    if (existingSource === 'written' && !window.confirm('This appointment already has a written prescription. Replace it with the uploaded one?')) {
      return
    }

    const ids = []
    try {
      for (const [i, { file }] of picked.entries()) {
        setBusy(`Uploading ${i + 1} of ${picked.length}…`)
        const res = await uploadFile(file, {
          scope: 'prescription',
          hospitalId,
          patientId,
          appointmentId,
          title: 'Prescription',
          documentType: 'prescription',
          // Handwriting needs more pixels than a gallery photo: 2000px keeps a
          // full page legible at ~200-400 KB as WebP.
          resize: { maxSide: 2000, quality: 0.82, type: 'image/webp' },
        })
        if (!res.success) {
          toast.error(`${file.name}: ${res.error}`)
          return
        }
        ids.push(res.document.id)
      }

      setBusy('Issuing prescription…')
      const res = await issueUploadedPrescription({ appointmentId, patientId, documentIds: ids, followUpDate, note })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(res.wasUpdate ? 'Prescription replaced' : 'Prescription issued')
      setPicked([])
      setReplacing(false)
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3 sm:p-4">
      {existingUpload && !replacing && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-700">
              This prescription was issued as an upload ({existingUpload.files.length} file{existingUpload.files.length === 1 ? '' : 's'}).
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => setReplacing(true)}>
              <Upload className="h-4 w-4" /> Replace
            </Button>
          </div>
          {(existingUpload.note || existingUpload.followUpDate) && (
            <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {existingUpload.note && <p className="whitespace-pre-wrap">{existingUpload.note}</p>}
              {existingUpload.followUpDate && <p className="mt-1 text-slate-600">Follow-up: <strong>{existingUpload.followUpDate}</strong></p>}
            </div>
          )}
          <UploadedPrescriptionFiles files={existingUpload.files} />
        </div>
      )}

      {showPicker && (
        <>
          {existingSource === 'written' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              This appointment already has a written prescription. Issuing an upload will replace it.
            </div>
          )}

          <label
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-300 px-4 py-6 text-center transition hover:border-blue-400 hover:bg-blue-50/40',
              (busy || picked.length >= MAX_FILES) && 'pointer-events-none opacity-60'
            )}
          >
            <Camera className="h-6 w-6 text-slate-400" />
            <span className="text-sm font-medium text-slate-700">Take a photo or choose files</span>
            <span className="text-xs text-slate-500">Photos are compressed · PDF max {getScopeLimit('prescription').label} · up to {MAX_FILES} pages</span>
            <input type="file" accept={DOCUMENT_ACCEPT} multiple className="hidden" onChange={onPick} disabled={Boolean(busy)} />
          </label>

          {picked.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {picked.map((p, i) => (
                <li key={`${p.file.name}-${i}`} className="flex items-center gap-3 px-2.5 py-2">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100">
                    {p.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element -- local object URL
                      <img src={p.preview} alt="" className="h-full w-full object-cover" />
                    ) : p.file.type === 'application/pdf' ? (
                      <FileText className="h-5 w-5 text-rose-500" />
                    ) : (
                      <ImageIcon className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">
                      <span className="mr-1 text-slate-400">{i + 1}.</span>
                      {p.file.name}
                    </p>
                    <p className="text-xs text-slate-500">{formatBytes(p.file.size)}</p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || busy} className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move up">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === picked.length - 1 || busy} className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move down">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => remove(i)} disabled={Boolean(busy)} className="p-1.5 text-slate-400 hover:text-rose-600" aria-label="Remove">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="rx-follow-up" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Follow-up date</Label>
              <Input id="rx-follow-up" type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} disabled={Boolean(busy)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rx-note" className="text-xs font-semibold uppercase tracking-wide text-slate-500">Note (optional)</Label>
              <Textarea id="rx-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Diagnosis or anything the patient should know" disabled={Boolean(busy)} />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            {replacing && (
              <Button type="button" variant="ghost" onClick={() => { setReplacing(false); setPicked([]) }} disabled={Boolean(busy)}>
                Cancel
              </Button>
            )}
            <Button type="button" onClick={issue} disabled={Boolean(busy) || picked.length === 0} className="bg-blue-600 text-white hover:bg-blue-700">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {busy || (existingSource ? 'Replace prescription' : 'Issue prescription')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
