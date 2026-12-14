'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { AppointmentCustomPrescriptionComposer } from '@/components/prescriptions/AppointmentCustomPrescriptionComposer'
import { UploadPrescriptionPanel, RxSourceBadge } from '@/components/prescriptions/UploadedPrescription'
import { MedicalReportsPanel } from '@/components/patients/MedicalReportsPanel'
import { ChevronLeft, Sparkles, PenLine, Camera } from 'lucide-react'
import { cn } from '@/lib/utils'
import Link from 'next/link'

export function AppointmentDetailsView({
  appointmentData,
  composerData = null,
  dbTemplates = [],
  appointmentId,
  showPrescriptionComposer = true,
}) {
  const {
    appointment,
    appointmentStatus,
    hasPrescription,
    existingRows,
    existingTemplateId,
    existingSource = null,
    existingUpload = null,
  } = appointmentData
  const patient = appointment?.patient || {}
  const hospitalId = composerData?.hospital?.registration_no || null
  // Write in the form, or upload a photo/scan. Opens on whichever the existing
  // prescription used.
  const [mode, setMode] = useState(existingSource === 'upload' ? 'upload' : 'write')

  const statusColors = {
    pending: 'bg-amber-50 text-amber-700 ring-amber-200',
    draft: 'bg-sky-50 text-sky-700 ring-sky-200',
    issued: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    amended: 'bg-violet-50 text-violet-700 ring-violet-200',
    cancelled: 'bg-rose-50 text-rose-700 ring-rose-200',
  }

  const formatDate = (dateStr) => {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  const initials = (patient.name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()

  return (
    <div className="bg-slate-50/60 rounded-lg">
      {/* Top bar — flat, dense */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-2 sm:px-4 h-12 sm:h-11 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link href="/dashboard/doctor/appointments">
              <Button variant="ghost" size="icon" className="h-9 w-9 sm:h-7 sm:w-7 -ml-1 text-slate-500 hover:text-slate-900">
                <ChevronLeft className="w-4 h-4" />
              </Button>
            </Link>
            <h1 className="text-[14px] font-semibold text-slate-900 tracking-tight uppercase">
              Prescription
            </h1>
            <span className="hidden sm:inline text-slate-300">·</span>
            <span className="hidden sm:inline text-[13px] text-slate-500 font-mono truncate">
              {appointmentId}
            </span>
            {appointmentStatus && (
              <Badge
                className={`ml-1 shrink-0 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset border-0 px-2 py-0 h-5 ${
                  statusColors[appointmentStatus] || 'bg-slate-50 text-slate-600 ring-slate-200'
                }`}
              >
                {appointmentStatus}
              </Badge>
            )}
            {hasPrescription && <RxSourceBadge source={existingSource} className="hidden sm:inline-flex" />}
          </div>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-9 sm:h-8 px-2 gap-1.5 shrink-0 text-[13px] font-semibold uppercase tracking-wide text-slate-600 hover:text-slate-900"
          >
            <Link href={`/dashboard/doctor/ai/${appointmentId}/prescribe/ai`}>
              <Sparkles className="h-4 w-4" />
              AI Assist
            </Link>
          </Button>
        </div>
      </div>

      {/* Main */}
      <div className="max-w-7xl mx-auto px-2 sm:px-4 py-3 space-y-3">
        {/* Patient strip — single dense row */}
        <div className="bg-white border border-slate-200 rounded-md">
          <div className="flex items-stretch divide-x divide-slate-200">
            {/* Identity */}
            <div className="flex items-center gap-2.5 px-3 py-2.5 min-w-0 flex-1">
              <div className="h-9 w-9 rounded bg-slate-900 text-white flex items-center justify-center shrink-0 text-[12px] font-semibold tracking-tight">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-slate-900 truncate leading-tight uppercase">
                  {patient.name || 'Unknown patient'}
                </div>
                <div className="text-[12px] text-slate-500 font-mono leading-tight mt-0.5">
                  {patient.registrationNo || 'N/A'}
                  {patient.loginNo && patient.loginNo !== patient.registrationNo && (
                    <span className="ml-2 text-slate-400">Login {patient.loginNo}</span>
                  )}
                </div>
                <div className="md:hidden text-[12px] text-slate-500 leading-tight mt-1 truncate">
                  {[patient.mobile, formatDate(appointment?.appointmentDate)].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>

            {/* Meta cells */}
            <Cell label="Email" value={patient.email} mono />
            <Cell label="Phone" value={patient.mobile} mono />
            <Cell label="Department" value={appointment?.department || 'Consultation'} />
            <Cell label="Date" value={formatDate(appointment?.appointmentDate)} />
          </div>

          {appointment?.reason && (
            <div className="border-t border-slate-200 px-3 py-2 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                Complaint
              </span>
              <span className="text-[13px] text-slate-700 sm:truncate capitalize">
                {appointment.reason}
              </span>
            </div>
          )}
        </div>

        {/* Lab reports and other records -- the patient's or the hospital's. */}
        {hospitalId && patient.id && (
          <MedicalReportsPanel patientId={patient.id} hospitalId={hospitalId} viewer="staff" collapsible />
        )}

        {/* Write the prescription, or upload a photo / scan of it */}
        {showPrescriptionComposer && (
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="tablist">
            {[
              { value: 'write', label: 'Write prescription', icon: PenLine },
              { value: 'upload', label: 'Upload photo / PDF', icon: Camera },
            ].map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[13px] font-semibold transition-colors',
                  mode === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        )}

        {showPrescriptionComposer && mode === 'upload' && (
          <UploadPrescriptionPanel
            appointmentId={appointmentId}
            patientId={patient.id}
            hospitalId={hospitalId}
            existingSource={hasPrescription ? existingSource : null}
            existingUpload={existingUpload}
          />
        )}

        {/* Composer. Kept mounted while on the upload tab so a half-written
            prescription survives a look at the other tab. */}
        {showPrescriptionComposer && (
          <div className={mode === 'write' ? undefined : 'hidden'}>
          <AppointmentCustomPrescriptionComposer
            appointmentId={appointmentId}
            appointment={appointment}
            patient={patient}
            patientId={patient.id}
            doctor={composerData?.doctor}
            hospital={composerData?.hospital}
            dbTemplates={dbTemplates}
            hasExistingPrescription={hasPrescription}
            existingRows={existingRows}
            existingTemplateId={existingTemplateId}
            onSubmit={(data) => {
              console.log('Prescription submitted:', data)
            }}
          />
          </div>
        )}
      </div>
    </div>
  )
}

function Cell({ label, value, mono = false, caps = true }) {
  return (
    <div className="px-3 py-2.5 min-w-0 hidden md:flex flex-col justify-center">
      <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold leading-tight">
        {label}
      </div>
      <div
        className={`text-[13px] text-slate-800 truncate leading-tight mt-1 ${
          mono ? 'font-mono' : caps ? 'capitalize' : ''
        }`}
      >
        {value || '—'}
      </div>
    </div>
  )
}
