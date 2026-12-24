import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function PATCH(request) {
  try {
    const supabase = await createClient()
    const body = await request.json()

    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const { type, profileData, hospitalData } = body

    // Update profile — only whitelisted fields to prevent privilege escalation.
    if (type === 'profile' || type === 'both') {
      const allowedProfile = {}
      for (const key of ['name', 'mobile', 'status']) {
        if (profileData?.[key] !== undefined) allowedProfile[key] = profileData[key]
      }

      if (Object.keys(allowedProfile).length > 0) {
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ ...allowedProfile, updated_at: new Date().toISOString() })
          .eq('id', user.id)

        if (profileError) throw profileError
      }
    }

    // Update hospital (only for hospital_admin) — only whitelisted fields.
    if ((type === 'hospital' || type === 'both') && hospitalData) {
      const { data: profileCheck } = await supabase
        .from('profiles')
        .select('role, hospital_id')
        .eq('id', user.id)
        .single()

      if (profileCheck?.role !== 'hospital_admin') {
        return NextResponse.json(
          { error: 'Only hospital admins can update hospital details' },
          { status: 403 }
        )
      }

      if (!profileCheck?.hospital_id) {
        return NextResponse.json(
          { error: 'Hospital not found' },
          { status: 404 }
        )
      }

      const ALLOWED_HOSPITAL_FIELDS = [
        'address', 'city', 'state', 'postal_code', 'phone',
        'administrator_name', 'hospital_type', 'website',
        'total_beds', 'icu_beds',
        'emergency_services', 'inpatient_services', 'ambulance_services',
        'feedback_enabled', 'upi_id', 'payment_qr_url',
      ]
      const allowedHospital = {}
      for (const key of ALLOWED_HOSPITAL_FIELDS) {
        if (hospitalData[key] !== undefined) allowedHospital[key] = hospitalData[key]
      }

      if (Object.keys(allowedHospital).length > 0) {
        const { error: hospitalError } = await supabase
          .from('hospitals')
          .update({ ...allowedHospital, updated_at: new Date().toISOString() })
          .eq('registration_no', profileCheck.hospital_id)

        if (hospitalError) throw hospitalError
      }
    }

    return NextResponse.json({
      message: 'Updated successfully',
      success: true,
    })
  } catch (error) {
    console.error('Update error:', error)
    return NextResponse.json(
      { error: 'Failed to update' },
      { status: 500 }
    )
  }
}
