import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isR2Configured, getObjectStream } from '@/lib/storage/r2'

/**
 * A hospital's UPI QR code: /api/hospital-qr/<registrationNo>?v=<docId>
 *
 * Same pattern as the logo route: streams the bytes from R2 so it works
 * same-origin in the booking flow. QR codes are shown to patients who are
 * about to pay, so no sign-in is required.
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
    .eq('document_type', 'payment_qr')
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
    console.error('Hospital QR fetch failed:', error)
    return new NextResponse(null, { status: 404 })
  }
}
