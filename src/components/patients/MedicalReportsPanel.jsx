'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  FlaskConical, Upload, Loader2, FileText, ImageIcon, Trash2, ExternalLink, ChevronDown, X, Building2, UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getPatientDocuments, getMyDocuments, getDocumentUrl, deleteDocument } from '@/actions/documents'
import { uploadFile, DOCUMENT_ACCEPT, formatBytes, getScopeLimit } from '@/lib/uploads/client'
import { cn } from '@/lib/utils'

export const REPORT_TYPES = [
  { value: 'lab_report', label: 'Lab report' },
  { value: 'blood_report', label: 'Blood test' },
  { value: 'x_ray', label: 'X-ray' },
  { value: 'scan', label: 'Scan (MRI / CT / Ultrasound)' },
  { value: 'discharge_summary', label: 'Discharge summary' },
  { value: 'old_prescription', label: 'Previous prescription' },
  { value: 'other', label: 'Other' },
]
const typeLabel = (v) => REPORT_TYPES.find((t) => t.value === v)?.label || 'Report'

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

/**
 * A patient's lab reports and other medical records (documents with scope
 * 'medical_report').
 *
 * viewer="staff":   one patient at one hospital. Pass patientId + hospitalId.
 *                   Used by doctors on the appointment and patient screens.
 * viewer="patient": the signed-in patient, across every hospital they are
 *                   registered at. Pass `targets` = [{ patientId, hospitalId,
 *                   hospitalName }] so an upload can be filed with one of them.
 *
 * Either side can upload; each report says who added it, so a doctor can tell
 * a hospital-issued report from a photo the patient took.
 */
export function MedicalReportsPanel({
  viewer = 'staff',
  patientId = null,
  hospitalId = null,
  targets = [],
  collapsible = false,
  title = 'Lab reports & records',
}) {
  const isPatient = viewer === 'patient'
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(!collapsible)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    try {
      const list = isPatient
        ? await getMyDocuments({ scope: 'medical_report' })
        : await getPatientDocuments(patientId, { scope: 'medical_report' })
      setReports(list)
    } catch (error) {
      console.error(error)
    } finally {
      setLoading(false)
    }
  }, [isPatient, patientId])

  useEffect(() => {
    load()
  }, [load])

  const view = async (report) => {
    // Opened synchronously so the popup isn't blocked, then pointed at the
    // signed URL once it arrives.
    const w = window.open('', '_blank')
    const res = await getDocumentUrl(report.id)
    if (!res.success) {
      w?.close()
      toast.error(res.error)
      return
    }
    if (w) w.location.href = res.url
    else window.location.href = res.url
  }

  const remove = async (report) => {
    if (!window.confirm(`Delete "${report.title || report.file_name}"?`)) return
    const res = await deleteDocument(report.id)
    if (!res.success) {
      toast.error(res.error)
      return
    }
    setReports((list) => list.filter((r) => r.id !== report.id))
    toast.success('Report deleted')
  }

  const canUpload = isPatient ? targets.length > 0 : Boolean(patientId && hospitalId)

  return (
    <section className="rounded-md border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => collapsible && setOpen((o) => !o)}
          className={cn('flex min-w-0 items-center gap-2 text-left', !collapsible && 'cursor-default')}
          aria-expanded={open}
        >
          <FlaskConical className="h-4 w-4 shrink-0 text-violet-600" />
          <span className="text-[13px] font-semibold uppercase tracking-wide text-slate-700">{title}</span>
          {!loading && (
            <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">{reports.length}</span>
          )}
          {collapsible && <ChevronDown className={cn('h-4 w-4 text-slate-400 transition-transform', open && 'rotate-180')} />}
        </button>
        {canUpload && (
          <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={() => { setOpen(true); setAdding(true) }}>
            <Upload className="h-3.5 w-3.5" /> Add report
          </Button>
        )}
      </div>

      {open && (
        <div className="border-t border-slate-100 px-3 py-3">
          {adding && (
            <AddReportForm
              isPatient={isPatient}
              targets={isPatient ? targets : [{ patientId, hospitalId }]}
              onCancel={() => setAdding(false)}
              onDone={() => { setAdding(false); load() }}
            />
          )}

          {loading ? (
            <div className="flex items-center gap-2 py-3 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading reports…
            </div>
          ) : reports.length === 0 ? (
            !adding && (
              <p className="py-3 text-center text-sm text-slate-400">
                {isPatient ? 'No reports yet. Add your lab or test reports so your doctor can see them.' : 'No reports for this patient yet.'}
              </p>
            )
          ) : (
            <ul className="divide-y divide-slate-100">
              {reports.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-violet-50">
                    {r.mime_type === 'application/pdf' ? (
                      <FileText className="h-4 w-4 text-violet-600" />
                    ) : (
                      <ImageIcon className="h-4 w-4 text-violet-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{r.title || r.file_name}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span>{typeLabel(r.document_type)}</span>
                      <span>· {fmtDate(r.created_at)}</span>
                      {r.size_bytes ? <span>· {formatBytes(r.size_bytes)}</span> : null}
                      {isPatient && r.hospital?.name && <span>· {r.hospital.name.trim()}</span>}
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide',
                          r.uploaded_by_role === 'patient' ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'
                        )}
                      >
                        {r.uploaded_by_role === 'patient' ? <UserRound className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
                        {r.uploaded_by_role === 'patient' ? (isPatient ? 'Added by you' : 'Added by patient') : 'Added by hospital'}
                      </span>
                    </p>
                    {r.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{r.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={() => view(r)}>
                      <ExternalLink className="h-4 w-4" /> <span className="hidden sm:inline">View</span>
                    </Button>
                    {r.mine && (
                      <button type="button" onClick={() => remove(r)} className="rounded p-1.5 text-slate-400 hover:text-rose-600" aria-label="Delete report">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function AddReportForm({ isPatient, targets, onCancel, onDone }) {
  const [files, setFiles] = useState([])
  const [title, setTitle] = useState('')
  const [type, setType] = useState('lab_report')
  const [description, setDescription] = useState('')
  const [targetIdx, setTargetIdx] = useState(0)
  const [busy, setBusy] = useState(null)

  const submit = async (e) => {
    e.preventDefault()
    if (!files.length) {
      toast.error('Choose the report file first')
      return
    }
    const target = targets[targetIdx]
    let ok = 0
    try {
      for (const [i, file] of files.entries()) {
        setBusy(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading…')
        const res = await uploadFile(file, {
          scope: 'medical_report',
          patientId: target.patientId,
          hospitalId: target.hospitalId,
          title: (title.trim() || typeLabel(type)) + (files.length > 1 ? ` (${i + 1}/${files.length})` : ''),
          description: description.trim() || undefined,
          documentType: type,
          resize: { maxSide: 2000, quality: 0.82, type: 'image/webp' },
        })
        if (!res.success) {
          toast.error(`${file.name}: ${res.error}`)
          continue
        }
        ok++
      }
    } finally {
      setBusy(null)
    }
    if (ok) {
      toast.success(ok === 1 ? 'Report added' : `${ok} files added`)
      onDone()
    }
  }

  return (
    <form onSubmit={submit} className="mb-3 space-y-3 rounded-md border border-violet-200 bg-violet-50/40 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-800">Add a report</p>
        <button type="button" onClick={onCancel} className="rounded p-1 text-slate-400 hover:text-slate-700" aria-label="Cancel">
          <X className="h-4 w-4" />
        </button>
      </div>

      <label className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-slate-300 bg-white px-3 py-3 hover:border-violet-400">
        <Upload className="h-5 w-5 shrink-0 text-slate-400" />
        <span className="min-w-0 text-sm text-slate-700">
          {files.length ? (
            <span className="block truncate">{files.map((f) => f.name).join(', ')}</span>
          ) : (
            <>Take a photo or choose a file <span className="text-slate-500">(photos are compressed · PDF max {getScopeLimit('medical_report').label})</span></>
          )}
        </span>
        <input type="file" accept={DOCUMENT_ACCEPT} multiple className="hidden" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 10))} disabled={Boolean(busy)} />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="report-type" className="text-xs text-slate-600">Type</Label>
          <select
            id="report-type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            disabled={Boolean(busy)}
            className="h-9 w-full rounded-md border border-input bg-white px-2.5 text-sm"
          >
            {REPORT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-title" className="text-xs text-slate-600">Title (optional)</Label>
          <Input id="report-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. CBC, 12 Dec" disabled={Boolean(busy)} />
        </div>
        {isPatient && targets.length > 1 && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="report-hospital" className="text-xs text-slate-600">Share with</Label>
            <select
              id="report-hospital"
              value={targetIdx}
              onChange={(e) => setTargetIdx(Number(e.target.value))}
              disabled={Boolean(busy)}
              className="h-9 w-full rounded-md border border-input bg-white px-2.5 text-sm"
            >
              {targets.map((t, i) => <option key={t.patientId} value={i}>{t.hospitalName || t.hospitalId}</option>)}
            </select>
            <p className="text-xs text-slate-500">Doctors at this hospital will be able to see the report.</p>
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="report-notes" className="text-xs text-slate-600">Notes (optional)</Label>
          <Input id="report-notes" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Lab name, fasting, anything relevant" disabled={Boolean(busy)} />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={Boolean(busy)}>Cancel</Button>
        <Button type="submit" size="sm" disabled={Boolean(busy) || !files.length} className="bg-violet-600 text-white hover:bg-violet-700">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {busy || 'Upload'}
        </Button>
      </div>
    </form>
  )
}
