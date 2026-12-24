import { NextResponse } from 'next/server'
import {
  getHospitalPatients,
  onboardPatient,
  updatePatient,
} from '@/actions/patients'
import { createClient } from '@/lib/supabase/server'
import { ageToStore } from '@/lib/patients/age'

export async function GET(request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Always derive hospital_id from the caller's profile — never trust query params.
    const { data: profile } = await supabase
      .from('profiles')
      .select('hospital_id, role')
      .eq('id', user.id)
      .single()

    if (!profile?.hospital_id) {
      return NextResponse.json(
        { error: 'No hospital associated with user' },
        { status: 400 }
      )
    }

    if (!['hospital_admin', 'receptionist', 'doctor', 'super_admin'].includes(profile.role)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const patients = await getHospitalPatients(profile.hospital_id)
    return NextResponse.json(patients)
  } catch (error) {
    console.error('Patients GET error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch patients' },
      { status: 500 }
    )
  }
}

export async function POST(request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Verify user is hospital_admin or reception
    const { data: userProfile } = await supabase
      .from('profiles')
      .select('hospital_id, role')
      .eq('id', user.id)
      .single()

    if (!userProfile?.hospital_id) {
      return NextResponse.json(
        { error: 'User has no hospital association' },
        { status: 400 }
      )
    }

    if (!['hospital_admin', 'receptionist'].includes(userProfile.role)) {
      return NextResponse.json(
        { error: 'Only hospital admins and receptionists can register patients' },
        { status: 403 }
      )
    }

    const patientData = await request.json()

    // Validate required fields
    if (!patientData.name || !patientData.mobile) {
      return NextResponse.json(
        { error: 'Name and mobile are required' },
        { status: 400 }
      )
    }

    // Age is compulsory, as on the registration form (a date of birth counts).
    if (ageToStore(patientData) === null) {
      return NextResponse.json(
        { error: 'Age is required (whole years, 0-150), or a valid date of birth' },
        { status: 400 }
      )
    }

    // Call the onboarding logic
    const result = await onboardPatient(
      patientData,
      userProfile.hospital_id,
      user.id
    )

    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    console.error('Patients POST error:', error)
    return NextResponse.json(
      { error: 'Failed to register patient' },
      { status: 500 }
    )
  }
}
