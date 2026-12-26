import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/rate-limit'

const checkRate = rateLimit({ windowMs: 60_000, max: 15 })

export async function POST(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const { allowed, retryAfter } = checkRate(`lookup:${ip}`)
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    )
  }

  try {
    const { registrationNo } = await request.json()
    if (!registrationNo || !registrationNo.trim()) {
      return NextResponse.json({ error: 'Registration number is required' }, { status: 400 })
    }

    const adminClient = await createAdminClient()
    const { data: profile, error } = await adminClient
      .from('profiles')
      .select(`
        id,
        role,
        email,
        status,
        access_granted,
        hospital_id,
        hospitals:hospital_id(
          account_status,
          name
        )
      `)
      .eq('registration_no', registrationNo.trim())
      .single()

    if (error || !profile) {
      return NextResponse.json({ error: 'Registration number not found' }, { status: 404 })
    }

    return NextResponse.json({
      role: profile.role,
      email: profile.email,
      status: profile.status,
      access_granted: profile.access_granted,
      hospital_id: profile.hospital_id,
      hospital_status: profile.hospitals?.account_status || null,
      hospital_name: profile.hospitals?.name || null,
    })
  } catch (error) {
    console.error('[Auth Lookup] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
