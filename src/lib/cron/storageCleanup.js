import { deleteObject, isR2Configured } from '@/lib/storage/r2'

/**
 * Remove prescription uploads that never became a prescription.
 *
 * A doctor's pages are uploaded first and the prescription is issued after
 * (issueUploadedPrescription). If they close the tab in between, or the issue
 * step fails, the files sit in R2 attached to nothing. After a day's grace
 * they are deleted -- bytes and row -- to keep the bucket inside the free tier.
 *
 * Files of a prescription that was later REPLACED are not touched: they are
 * soft-deleted (deleted_at set) and kept as part of the record.
 */
const GRACE_MS = 24 * 60 * 60 * 1000
const BATCH = 200

export async function cleanOrphanPrescriptionUploads(supabase, { dryRun = false } = {}) {
  if (!isR2Configured()) return { checked: 0, orphans: 0, deleted: 0, skipped: 'R2 not configured' }

  const cutoff = new Date(Date.now() - GRACE_MS).toISOString()
  const { data: candidates, error } = await supabase
    .from('documents')
    .select('id, storage_key, appointment_id')
    .eq('scope', 'prescription')
    .is('deleted_at', null)
    .lt('created_at', cutoff)
    .order('created_at', { ascending: true })
    .limit(BATCH)
  if (error) throw error
  if (!candidates?.length) return { checked: 0, orphans: 0, deleted: 0 }

  // Every file referenced by an uploaded prescription on those appointments.
  const apptIds = [...new Set(candidates.map((d) => d.appointment_id).filter(Boolean))]
  const referenced = new Set()
  if (apptIds.length) {
    const { data: rxs, error: rxError } = await supabase
      .from('prescriptions')
      .select('metadata')
      .in('appointment_id', apptIds)
    if (rxError) throw rxError
    for (const rx of rxs || []) for (const id of rx.metadata?.document_ids || []) referenced.add(id)
  }

  const orphans = candidates.filter((d) => !referenced.has(d.id))
  if (dryRun || orphans.length === 0) {
    return { checked: candidates.length, orphans: orphans.length, deleted: 0 }
  }

  let deleted = 0
  for (const doc of orphans) {
    try {
      await deleteObject(doc.storage_key)
      const { error: delError } = await supabase.from('documents').delete().eq('id', doc.id)
      if (delError) throw delError
      deleted++
    } catch (e) {
      console.error('[cron/storage] could not remove orphan upload', doc.id, e)
    }
  }
  return { checked: candidates.length, orphans: orphans.length, deleted }
}
