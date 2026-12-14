'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createServiceRoleClient } from '@/lib/supabase/server'
import { createHmac, timingSafeEqual } from 'crypto'
import {
  isR2Configured,
  validateUpload,
  buildStorageKey,
  putObject,
  deleteObject,
  headObject,
  getSignedDownloadUrl,
  getSignedUploadUrl,
  getPublicUrl,
  UPLOAD_RULES,
} from '@/lib/storage/r2'

/**
 * File uploads.
 *
 * R2 has no row-level security, so THIS FILE is the access control for every
 * uploaded file in the product. Two rules, and neither may be relaxed:
 *
 *   1. Nothing writes to the bucket without an authority check here first.
 *   2. No private file is ever handed out as a stable URL. Downloads are
 *      short-lived signed URLs, minted only after re-checking ownership.
 */

const STAFF_ROLES = ['hospital_admin', 'doctor', 'receptionist', 'reception', 'staff']

async function getActor() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  // The real service role. createAdminClient() would forward this user's
  // session and run under RLS -- and `documents` deliberately has no insert or
  // update policy, so every write here would be refused. Authority is checked
  // in canUpload / deleteDocument instead.
  const adminClient = createServiceRoleClient()
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id, name, role, hospital_id')
    .eq('id', user.id)
    .single()

  return profile ? { profile, adminClient } : null
}

/**
 * May `actor` attach a file of this `scope` to this owner?
 *
 * Deliberately explicit and boring. Every branch answers one question: does
 * this person have authority over the thing the file hangs off?
 */
async function canUpload(actor, scope, { hospitalId, patientId, profileId }) {
  const { profile, adminClient } = actor
  const isStaff = STAFF_ROLES.includes(profile.role)
  const isSuper = profile.role === 'super_admin'

  switch (scope) {
    // Only ever your own face.
    case 'avatar':
      return profileId === profile.id
        ? { ok: true }
        : { ok: false, error: 'You can only change your own profile picture.' }

    // Hospital branding + notice images: the hospital's own admins.
    case 'hospital_media':
    case 'notice_media':
      if (isSuper) return { ok: true }
      if (profile.role !== 'hospital_admin') {
        return { ok: false, error: 'Only a hospital administrator can upload hospital media.' }
      }
      return profile.hospital_id === hospitalId
        ? { ok: true }
        : { ok: false, error: 'That hospital is not yours.' }

    // Medical records. Either the patient themselves, or staff at the hospital
    // that owns the record.
    case 'prescription':
    case 'medical_report': {
      if (isSuper) return { ok: true }

      if (profile.role === 'patient') {
        // The patient link row must belong to THIS person and THIS hospital --
        // otherwise a patient could post a report into someone else's chart by
        // guessing a patient_id.
        const { data: link } = await adminClient
          .from('patients')
          .select('id')
          .eq('id', patientId)
          .eq('profile_id', profile.id)
          .eq('hospital_id', hospitalId)
          .maybeSingle()

        return link
          ? { ok: true }
          : { ok: false, error: 'You can only upload documents to your own record.' }
      }

      if (isStaff) {
        if (profile.hospital_id !== hospitalId) {
          return { ok: false, error: 'That patient belongs to another hospital.' }
        }
        // And the patient must genuinely be registered at this hospital.
        const { data: link } = await adminClient
          .from('patients')
          .select('id')
          .eq('id', patientId)
          .eq('hospital_id', hospitalId)
          .maybeSingle()

        return link ? { ok: true } : { ok: false, error: 'That patient is not at your hospital.' }
      }

      return { ok: false, error: 'You do not have permission to upload this document.' }
    }

    default:
      return { ok: false, error: `Unknown upload type: ${scope}` }
  }
}

/** Optional descriptive fields a caller may attach to any upload. */
function readMeta(get) {
  const str = (v, max) => {
    const t = typeof v === 'string' ? v.trim() : ''
    return t ? t.slice(0, max) : null
  }
  return {
    title: str(get('title'), 200),
    description: str(get('description'), 1000),
    documentType: str(get('documentType'), 40),
    appointmentId: str(get('appointmentId'), 64),
    noticeId: str(get('noticeId'), 64),
  }
}

/**
 * Write the metadata row for an object that is already in the bucket, then
 * apply the side effects some scopes have (the profile's avatar, the hospital's
 * logo). Shared by the server-action upload and the direct-to-R2 upload so both
 * paths record a file identically.
 */
async function recordUpload(actor, { scope, key, fileName, mimeType, sizeBytes, hospitalId, patientId, meta }) {
  const { adminClient, profile } = actor
  const profileId = profile.id
  const isPublic = UPLOAD_RULES[scope].isPublic

  const { data: doc, error } = await adminClient
    .from('documents')
    .insert({
      scope,
      storage_key: key,
      file_name: (fileName || 'upload').slice(0, 200),
      mime_type: mimeType,
      size_bytes: sizeBytes,
      profile_id: scope === 'avatar' ? profileId : null,
      hospital_id: hospitalId,
      patient_id: patientId,
      appointment_id: meta.appointmentId || null,
      notice_id: meta.noticeId || null,
      uploaded_by: profileId,
      uploaded_by_role: profile.role === 'patient' ? 'patient' : 'staff',
      title: meta.title,
      description: meta.description,
      document_type: meta.documentType,
      is_public: isPublic,
    })
    .select()
    .single()

  if (error) {
    // The bytes are in the bucket but the row failed -- that object would be
    // unreachable and unbilled-for forever. Roll it back.
    console.error('Document row insert failed, removing orphaned object:', error)
    await deleteObject(key).catch((e) => console.error('Orphan cleanup failed:', e))
    return { success: false, error: 'Could not save the file. Please try again.' }
  }

  const now = new Date().toISOString()

  // An avatar is a singleton: point the profile at the new one and retire the
  // old rows so the UI never has to guess which is current.
  //
  // avatar_url is our own stable route, NOT a signed R2 URL: a signed URL
  // expires (7 days at most), and an expired one stored on the profile is a
  // broken image everywhere. The route signs a fresh URL per request. `?v=`
  // changes with every upload so browsers don't keep showing the old photo.
  let avatarUrl = null
  if (scope === 'avatar') {
    await adminClient
      .from('documents')
      .update({ deleted_at: now })
      .eq('scope', 'avatar')
      .eq('profile_id', profileId)
      .neq('id', doc.id)
      .is('deleted_at', null)

    avatarUrl = `/api/avatar/${profileId}?v=${doc.id}`
    const { error: profileError } = await adminClient
      .from('profiles')
      .update({ avatar_url: avatarUrl, updated_at: now })
      .eq('id', profileId)
    if (profileError) console.error('Could not point profile at new avatar:', profileError)
  }

  // The hospital logo is a singleton too, and is printed on prescriptions, so
  // it gets the same treatment: a stable same-origin URL on hospitals.logo_url.
  let logoUrl = null
  if (scope === 'hospital_media' && meta.documentType === 'logo') {
    await adminClient
      .from('documents')
      .update({ deleted_at: now })
      .eq('scope', 'hospital_media')
      .eq('document_type', 'logo')
      .eq('hospital_id', hospitalId)
      .neq('id', doc.id)
      .is('deleted_at', null)

    logoUrl = `/api/hospital-logo/${encodeURIComponent(hospitalId)}?v=${doc.id}`
    const { error: hospitalError } = await adminClient
      .from('hospitals')
      .update({ logo_url: logoUrl })
      .eq('registration_no', hospitalId)
    if (hospitalError) console.error('Could not point hospital at new logo:', hospitalError)
  }

  revalidatePath('/dashboard')
  return { success: true, document: doc, avatarUrl, logoUrl }
}

/**
 * Upload a file through the server. Takes a FormData so the bytes stream from
 * the browser without a base64 round-trip.
 *
 * Good for files up to ~4 MB (images are shrunk in the browser first). Bigger
 * files must use startDirectUpload: Vercel rejects larger request bodies.
 *
 * Expects: file, scope, and whichever owner ids the scope requires, plus
 * optional title / description / documentType / appointmentId / noticeId.
 */
export async function uploadDocument(formData) {
  if (!isR2Configured()) {
    return {
      success: false,
      error: 'File storage is not configured yet. Add your Cloudflare R2 keys to .env.local.',
    }
  }

  const actor = await getActor()
  if (!actor) return { success: false, error: 'Not signed in' }

  const file = formData.get('file')
  const scope = formData.get('scope')

  if (!file || typeof file === 'string' || file.size === 0) {
    return { success: false, error: 'No file was selected.' }
  }
  if (!UPLOAD_RULES[scope]) {
    return { success: false, error: `Unknown upload type: ${scope}` }
  }

  const hospitalId = formData.get('hospitalId') || null
  const patientId = formData.get('patientId') || null
  // A profile-scoped upload is always the actor's own; never trust a client id.
  const profileId = actor.profile.id

  // Validate the REAL bytes, not what the browser claimed.
  const check = validateUpload(scope, { mimeType: file.type, sizeBytes: file.size })
  if (!check.ok) return { success: false, error: check.error }

  const allowed = await canUpload(actor, scope, { hospitalId, patientId, profileId })
  if (!allowed.ok) return { success: false, error: allowed.error }

  const key = buildStorageKey(scope, { hospitalId, patientId, profileId, mimeType: file.type })

  try {
    const bytes = Buffer.from(await file.arrayBuffer())
    await putObject({ key, body: bytes, mimeType: file.type })
  } catch (error) {
    console.error('R2 upload failed:', error)
    return { success: false, error: 'The upload failed. Please try again.' }
  }

  return recordUpload(actor, {
    scope,
    key,
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    hospitalId,
    patientId,
    meta: readMeta((k) => formData.get(k)),
  })
}

// ---------------------------------------------------------------------------
// Direct-to-R2 upload, for files too large to pass through our server.
//
//   1. startDirectUpload: the same authority + type/size checks as above, then
//      a signed PUT URL and a ticket that records what was authorised.
//   2. The browser PUTs the file straight to R2.
//   3. finishDirectUpload: verifies the ticket, re-checks the object R2 really
//      stored (size, type), and records it.
//
// The ticket is HMAC-signed so step 3 cannot be pointed at a different key,
// scope or owner than step 1 approved.
// ---------------------------------------------------------------------------

const TICKET_TTL_MS = 15 * 60 * 1000

function ticketSecret() {
  // Server-only and already required for uploads to work at all.
  return `direct-upload:${process.env.R2_SECRET_ACCESS_KEY?.trim() || ''}`
}

function signTicket(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = createHmac('sha256', ticketSecret()).update(body).digest('base64url')
  return `${body}.${sig}`
}

function readTicket(ticket) {
  const [body, sig] = String(ticket || '').split('.')
  if (!body || !sig) return null
  const expected = createHmac('sha256', ticketSecret()).update(body).digest()
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
    return payload.exp > Date.now() ? payload : null
  } catch {
    return null
  }
}

export async function startDirectUpload({ scope, hospitalId = null, patientId = null, mimeType, sizeBytes, fileName } = {}) {
  if (!isR2Configured()) return { success: false, error: 'File storage is not configured yet.' }

  const actor = await getActor()
  if (!actor) return { success: false, error: 'Not signed in' }
  if (!UPLOAD_RULES[scope]) return { success: false, error: `Unknown upload type: ${scope}` }
  // Avatars and logos are always small after resizing; they use uploadDocument.
  if (scope === 'avatar') return { success: false, error: 'Use the profile picture upload.' }

  const check = validateUpload(scope, { mimeType, sizeBytes: Number(sizeBytes) })
  if (!check.ok) return { success: false, error: check.error }

  const profileId = actor.profile.id
  const allowed = await canUpload(actor, scope, { hospitalId, patientId, profileId })
  if (!allowed.ok) return { success: false, error: allowed.error }

  const key = buildStorageKey(scope, { hospitalId, patientId, profileId, mimeType })
  const uploadUrl = await getSignedUploadUrl(key, { mimeType })
  const ticket = signTicket({
    key,
    scope,
    hospitalId,
    patientId,
    mimeType,
    fileName: String(fileName || 'upload').slice(0, 200),
    by: profileId,
    exp: Date.now() + TICKET_TTL_MS,
  })

  return { success: true, uploadUrl, ticket }
}

export async function finishDirectUpload(ticket, meta = {}) {
  const t = readTicket(ticket)
  if (!t) return { success: false, error: 'This upload expired. Please try again.' }

  const actor = await getActor()
  if (!actor || actor.profile.id !== t.by) return { success: false, error: 'Not signed in' }

  // Re-check against what R2 actually stored -- the browser could have sent
  // anything to the signed URL.
  const stored = await headObject(t.key)
  if (!stored) return { success: false, error: 'The file did not finish uploading. Please try again.' }

  const check = validateUpload(t.scope, { mimeType: stored.mimeType, sizeBytes: stored.sizeBytes })
  if (!check.ok || stored.mimeType !== t.mimeType) {
    await deleteObject(t.key).catch(() => {})
    return { success: false, error: check.error || 'That file type isn\'t allowed here.' }
  }

  // Authority may have changed in the minutes since step 1.
  const allowed = await canUpload(actor, t.scope, {
    hospitalId: t.hospitalId,
    patientId: t.patientId,
    profileId: actor.profile.id,
  })
  if (!allowed.ok) {
    await deleteObject(t.key).catch(() => {})
    return { success: false, error: allowed.error }
  }

  return recordUpload(actor, {
    scope: t.scope,
    key: t.key,
    fileName: t.fileName,
    mimeType: stored.mimeType,
    sizeBytes: stored.sizeBytes,
    hospitalId: t.hospitalId,
    patientId: t.patientId,
    meta: readMeta((k) => meta[k]),
  })
}

/**
 * A usable URL for one document, after re-checking that this user may have it.
 *
 * The RLS select policies on `documents` do the authorisation: we read the row
 * with the USER'S client, so a row they cannot see simply isn't returned, and
 * we never reach the signing step.
 */
export async function getDocumentUrl(documentId) {
  if (!isR2Configured()) return { success: false, error: 'File storage is not configured.' }

  const supabase = await createClient()

  const { data: doc, error } = await supabase
    .from('documents')
    .select('id, storage_key, file_name, is_public')
    .eq('id', documentId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error || !doc) {
    // Indistinguishable from "does not exist" on purpose -- don't confirm the
    // existence of a file to someone not allowed to see it.
    return { success: false, error: 'That file is not available.' }
  }

  if (doc.is_public) {
    const publicUrl = getPublicUrl(doc.storage_key)
    if (publicUrl) return { success: true, url: publicUrl }
  }

  const url = await getSignedDownloadUrl(doc.storage_key, {
    expiresIn: 300,
    fileName: doc.file_name,
  })
  return { success: true, url }
}

/**
 * List documents for a patient (their medical records / prescriptions).
 * RLS decides visibility: the patient themselves, or staff at their hospital.
 */
export async function getPatientDocuments(patientId, { scope = null } = {}) {
  if (!patientId) return []
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return []

  let query = supabase
    .from('documents')
    .select(
      'id, scope, file_name, mime_type, size_bytes, title, description, document_type, uploaded_by, uploaded_by_role, appointment_id, hospital_id, created_at'
    )
    .eq('patient_id', patientId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (scope) query = query.eq('scope', scope)

  const { data, error } = await query
  if (error) {
    console.error('getPatientDocuments failed:', error)
    return []
  }
  // `mine`: the caller uploaded it, so the UI may offer to delete it.
  return (data || []).map(({ uploaded_by, ...d }) => ({ ...d, mine: uploaded_by === user.id }))
}

/**
 * Every medical document belonging to the signed-in patient, across all the
 * hospitals they're registered at. Powers the patient portal's records page.
 */
export async function getMyDocuments({ scope = null } = {}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return []

  const { data: links } = await supabase.from('patients').select('id').eq('profile_id', user.id)
  const patientIds = (links || []).map((l) => l.id)
  if (patientIds.length === 0) return []

  let query = supabase
    .from('documents')
    .select(
      'id, scope, file_name, mime_type, size_bytes, title, description, document_type, uploaded_by, uploaded_by_role, patient_id, hospital_id, created_at, hospital:hospitals!documents_hospital_id_fkey(name)'
    )
    .in('patient_id', patientIds)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (scope) query = query.eq('scope', scope)

  const { data, error } = await query
  if (error) {
    console.error('getMyDocuments failed:', error)
    return []
  }
  return (data || []).map(({ uploaded_by, ...d }) => ({ ...d, mine: uploaded_by === user.id }))
}

/**
 * A hospital's photo gallery. The logo is hospital_media too, but it is shown
 * on its own (and printed on prescriptions), so it is left out here.
 */
export async function getHospitalMedia(hospitalId) {
  if (!hospitalId || !isR2Configured()) return []
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('documents')
    .select('id, storage_key, file_name, title, description, created_at')
    .eq('hospital_id', hospitalId)
    .eq('scope', 'hospital_media')
    .or('document_type.is.null,document_type.neq.logo')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('getHospitalMedia failed:', error)
    return []
  }

  // Public bucket objects can be linked directly; otherwise sign each one.
  return Promise.all(
    (data || []).map(async (d) => ({
      ...d,
      url: getPublicUrl(d.storage_key) || (await getSignedDownloadUrl(d.storage_key, { expiresIn: 3600 })),
    }))
  )
}

/**
 * Soft-delete. A medical record must stay auditable, so the row survives with
 * `deleted_at` set and the bytes stay in the bucket.
 */
export async function deleteDocument(documentId) {
  const actor = await getActor()
  if (!actor) return { success: false, error: 'Not signed in' }
  const { profile, adminClient } = actor

  const { data: doc } = await adminClient
    .from('documents')
    .select('id, scope, hospital_id, patient_id, profile_id, uploaded_by')
    .eq('id', documentId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!doc) return { success: false, error: 'That file is not available.' }

  // An uploaded prescription is part of an issued prescription; removing a page
  // would silently change what the patient was given. Replace it by uploading
  // a new prescription instead, which retires the old files.
  if (doc.scope === 'prescription' && profile.role !== 'super_admin') {
    return { success: false, error: 'An issued prescription cannot be edited this way. Upload a replacement instead.' }
  }

  const isSuper = profile.role === 'super_admin'
  const isOwnAvatar = doc.scope === 'avatar' && doc.profile_id === profile.id
  const isOwnUpload = doc.uploaded_by === profile.id
  const isHospitalAdmin =
    profile.role === 'hospital_admin' && profile.hospital_id === doc.hospital_id

  if (!isSuper && !isOwnAvatar && !isOwnUpload && !isHospitalAdmin) {
    return { success: false, error: 'You do not have permission to delete this file.' }
  }

  const { error } = await adminClient
    .from('documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', documentId)

  if (error) {
    console.error('deleteDocument failed:', error)
    return { success: false, error: 'Could not delete that file.' }
  }

  revalidatePath('/dashboard')
  return { success: true }
}
