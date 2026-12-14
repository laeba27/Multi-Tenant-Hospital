'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { getMyHospitalRecords } from '@/actions/patients'
import { MedicalReportsPanel } from '@/components/patients/MedicalReportsPanel'

/**
 * Patient portal: every lab report and medical record on file, from any of the
 * patient's hospitals, and the place to add new ones. A report is filed with
 * one hospital, and only that hospital's staff can see it.
 */
export default function MyReportsView() {
  const [targets, setTargets] = useState(null)

  useEffect(() => {
    getMyHospitalRecords()
      .then((res) =>
        setTargets(
          (res.records || [])
            .filter((r) => r.is_active !== false)
            .map((r) => ({ patientId: r.id, hospitalId: r.hospital_id, hospitalName: r.hospital?.name?.trim() }))
        )
      )
      .catch(() => setTargets([]))
  }, [])

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-10">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Lab Reports</h1>
        <p className="mt-0.5 text-sm text-gray-500">
          Add test results, scans and older prescriptions so your doctor has them at your next visit.
        </p>
      </div>

      {targets === null ? (
        <div className="flex items-center gap-2 py-10 text-sm text-gray-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : (
        <>
          {targets.length === 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              You can add reports once you are registered at a hospital.
            </p>
          )}
          <MedicalReportsPanel viewer="patient" targets={targets} title="My reports" />
        </>
      )}
    </div>
  )
}
