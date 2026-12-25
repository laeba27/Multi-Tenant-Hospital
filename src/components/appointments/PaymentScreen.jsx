'use client'

import { useState } from 'react'
import {
  QrCode, CheckCircle2, Upload, Loader2, ExternalLink, ArrowRight, Camera,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { claimPayment } from '@/actions/patients'
import { uploadFile, IMAGE_ACCEPT } from '@/lib/uploads/client'

/**
 * Shown to a patient right after they book an appointment, if the hospital has
 * UPI configured. Displays the QR code / UPI ID and lets the patient:
 *   1. Pay via any UPI app (scanning the QR or copying the VPA)
 *   2. Optionally upload a screenshot of the payment confirmation
 *   3. Click "I've paid" to move the appointment to payment_claimed
 *   4. Or skip and pay at the counter
 */
export function PaymentScreen({
  appointmentId,
  hospitalName,
  amountDue,
  upiId,
  paymentQrUrl,
  hospitalId,
  patientId,
  onDone,
}) {
  const [uploading, setUploading] = useState(false)
  const [proofDocId, setProofDocId] = useState(null)
  const [proofPreview, setProofPreview] = useState(null)
  const [claiming, setClaiming] = useState(false)
  const [claimed, setClaimed] = useState(false)

  const upiDeepLink = upiId && amountDue > 0
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&am=${amountDue}&tn=${encodeURIComponent(`Appointment ${appointmentId}`)}`
    : null

  const handleProofUpload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setUploading(true)
    try {
      const res = await uploadFile(file, {
        scope: 'medical_report',
        hospitalId,
        patientId,
        title: 'Payment screenshot',
        documentType: 'payment_proof',
        resize: { maxSide: 1200, quality: 0.82, type: 'image/webp' },
      })
      if (!res.success) {
        toast.error(res.error || 'Could not upload the screenshot')
        return
      }
      setProofDocId(res.document.id)
      setProofPreview(URL.createObjectURL(file))
      toast.success('Screenshot attached')
    } catch {
      toast.error('Could not upload the screenshot')
    } finally {
      setUploading(false)
    }
  }

  const handleClaim = async () => {
    setClaiming(true)
    const res = await claimPayment({ appointmentId, proofDocumentId: proofDocId })
    setClaiming(false)

    if (!res.success) {
      toast.error(res.error || 'Could not confirm payment')
      return
    }
    setClaimed(true)
    toast.success(res.message)
  }

  if (claimed) {
    return (
      <div className="mx-auto max-w-md space-y-6 py-8 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-gray-900">Payment Noted</h2>
          <p className="mt-1 text-sm text-gray-600">
            {hospitalName} will verify your payment and confirm the appointment.
            You&apos;ll receive a notification once it&apos;s confirmed.
          </p>
        </div>
        <Button onClick={onDone} className="bg-indigo-600 hover:bg-indigo-700">
          View My Appointments <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-lg space-y-6 py-4">
      <div className="text-center">
        <h2 className="text-lg font-bold text-gray-900">Complete Payment</h2>
        <p className="mt-1 text-sm text-gray-500">
          Pay <strong className="text-gray-900">₹{Number(amountDue || 0).toLocaleString('en-IN')}</strong> to {hospitalName} via UPI
        </p>
      </div>

      {/* QR Code + UPI ID */}
      <div className="rounded-xl border border-gray-200 bg-white p-5 text-center space-y-4">
        {paymentQrUrl ? (
          <div className="inline-block rounded-lg border border-gray-200 bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={paymentQrUrl}
              alt="UPI QR Code"
              className="mx-auto h-48 w-48 object-contain"
            />
          </div>
        ) : (
          <div className="mx-auto flex h-40 w-40 items-center justify-center rounded-lg border-2 border-dashed border-gray-300">
            <QrCode className="h-12 w-12 text-gray-300" />
          </div>
        )}

        {upiId && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">UPI ID</p>
            <p className="font-mono text-sm font-semibold text-gray-900 select-all">{upiId}</p>
            <button
              type="button"
              onClick={() => { navigator.clipboard?.writeText(upiId); toast.success('UPI ID copied') }}
              className="text-xs text-indigo-600 hover:underline"
            >
              Copy to clipboard
            </button>
          </div>
        )}

        {upiDeepLink && (
          <a
            href={upiDeepLink}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
          >
            <ExternalLink className="h-4 w-4" /> Pay with UPI App
          </a>
        )}

        <div className="border-t border-gray-100 pt-4">
          <p className="text-xs text-gray-500">
            Scan the QR code or use the UPI ID in any UPI app (Google Pay, PhonePe, Paytm, etc.)
          </p>
        </div>
      </div>

      {/* Proof upload */}
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-3">
        <p className="text-sm font-medium text-gray-700">
          Upload payment screenshot <span className="text-gray-400">(optional)</span>
        </p>
        <p className="text-xs text-gray-500">
          A screenshot helps the hospital verify your payment faster.
        </p>

        {proofPreview ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={proofPreview} alt="Payment proof" className="h-16 w-16 rounded-lg border object-cover" />
            <span className="text-sm text-emerald-700 font-medium">Screenshot attached</span>
          </div>
        ) : (
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:border-indigo-300 hover:text-indigo-700 transition ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            {uploading ? 'Uploading…' : 'Attach screenshot'}
            <input type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={handleProofUpload} disabled={uploading} />
          </label>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-3">
        <Button
          onClick={handleClaim}
          disabled={claiming}
          className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {claiming ? 'Confirming…' : 'I\'ve Paid'}
        </Button>
        <Button
          variant="ghost"
          onClick={onDone}
          disabled={claiming}
          className="w-full text-gray-500 hover:text-gray-700"
        >
          Skip — I&apos;ll pay at the counter
        </Button>
      </div>
    </div>
  )
}
