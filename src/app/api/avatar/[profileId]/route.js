import { NextResponse } from 'next/server'
import { createClient, createServiceRoleClient } from '@/lib/supabase/server'
import { isR2Configured, getSignedDownloadUrl } from '@/lib/storage/r2'

/**
 * The stable address of a profile picture: /api/avatar/<profileId>?v=<docId>
 *
 * `profiles.avatar_url` stores THIS path, never an R2 URL. The bucket is
 * private, so any R2 URL is a signed one that expires (7 days at most) -- and a
 * stored, expired URL is a broken image everywhere the avatar is shown. This
 * route mints a fresh signed URL on every (uncached) request and redirects.
 *
 * `?v=` is the document id of the upload. It is ignored here; it only exists so
 * that a new photo gets a new URL and the browser drops its cached redirect.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The signed URL lives an hour; the browser may reuse the redirect for a bit
// less than that so it never follows a redirect to an already-expired URL.
const SIGNED_TTL = 60 * 60
const REDIRECT_CACHE = 50 * 60

export async function GET(_request, { params }) {
  const { profileId } = await params
  if (!UUID.test(profileId || '')) {
    return new NextResponse(null, { status: 404 })
  }

  // Profile pictures are visible to signed-in users only -- they appear in
  // staff lists, patient lists and appointment screens, never on public pages.
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return new NextResponse(null, { status: 401 })

  if (!isR2Configured()) return new NextResponse(null, { status: 404 })

  // Service role: RLS only lets a user read their OWN avatar row, but this
  // route serves other people's pictures (staff lists, patient lists).
  const adminClient = createServiceRoleClient()
  const { data: doc } = await adminClient
    .from('documents')
    .select('storage_key')
    .eq('scope', 'avatar')
    .eq('profile_id', profileId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!doc) return new NextResponse(null, { status: 404 })

  const url = await getSignedDownloadUrl(doc.storage_key, { expiresIn: SIGNED_TTL })
  const response = NextResponse.redirect(url, 302)
  response.headers.set('Cache-Control', `private, max-age=${REDIRECT_CACHE}`)
  return response
}
