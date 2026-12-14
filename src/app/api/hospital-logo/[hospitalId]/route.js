import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isR2Configured, getObjectStream } from '@/lib/storage/r2'

/**
 * A hospital's logo: /api/hospital-logo/<registrationNo>?v=<docId>
 *
 * Streams the bytes rather than redirecting to R2. The logo is drawn into the
 * prescription PDF with html2canvas, and a cross-origin image would taint that
 * canvas (or need CORS on the bucket); served from our own origin it just works.
 *
 * Logos are branding, printed on every prescription the hospital hands out, so
 * no sign-in is required. `?v=` changes with each upload, which is what makes
 * the long cache safe.
 */

const HOSPITAL_ID = /^[A-Za-z0-9_-]{1,64}$/

export async function GET(_request, { params }) {
  const { hospitalId } = await params
  if (!HOSPITAL_ID.test(hospitalId || '') || !isR2Configured()) {
    return new NextResponse(null, { status: 404 })
  }

  const admin = createServiceRoleClient()
  const { data: doc } = await admin
    .from('documents')
    .select('storage_key')
    .eq('scope', 'hospital_media')
    .eq('document_type', 'logo')
    .eq('hospital_id', hospitalId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!doc) return new NextResponse(null, { status: 404 })

  try {
    const object = await getObjectStream(doc.storage_key)
    return new NextResponse(object.body, {
      headers: {
        'Content-Type': object.mimeType || 'application/octet-stream',
        ...(object.sizeBytes ? { 'Content-Length': String(object.sizeBytes) } : {}),
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('Hospital logo fetch failed:', error)
    return new NextResponse(null, { status: 404 })
  }
}
