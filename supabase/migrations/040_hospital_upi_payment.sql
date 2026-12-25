-- =========================================================
-- Hospital UPI / QR payment for patient self-booking
--
-- Each hospital can configure a UPI ID and optionally upload a QR code image.
-- When a patient books online, they see the QR / UPI details, pay via any
-- UPI app, and mark themselves as "I've paid". The appointment then moves to
-- 'payment_pending_verification' until reception confirms the payment came
-- through on the hospital's bank/UPI app.
--
-- No payment gateway, no fees, money goes directly to the hospital.
-- =========================================================

-- ---------------------------------------------------------
-- 1. Hospital UPI configuration
-- ---------------------------------------------------------

alter table public.hospitals
  add column if not exists upi_id text;

alter table public.hospitals
  add column if not exists payment_qr_url text;

comment on column public.hospitals.upi_id is
  'The hospital''s UPI VPA (e.g. hospital@upi). Shown to patients at booking so they can pay directly.';
comment on column public.hospitals.payment_qr_url is
  'URL of the hospital''s UPI QR code image (uploaded to R2 as hospital_media). Shown to patients at booking.';

-- ---------------------------------------------------------
-- 2. Payment proof on appointments
--
-- When a patient claims they've paid, we record when and an optional
-- screenshot (a document id from the documents table). Reception sees
-- this in their queue and confirms after checking their UPI app.
-- ---------------------------------------------------------

alter table public.appointments
  add column if not exists payment_claimed_at timestamptz;

alter table public.appointments
  add column if not exists payment_proof_document_id uuid references public.documents(id) on delete set null;

alter table public.appointments
  add column if not exists payment_verified_by uuid references public.profiles(id) on delete set null;

alter table public.appointments
  add column if not exists payment_verified_at timestamptz;

comment on column public.appointments.payment_claimed_at is
  'When the patient clicked "I''ve paid". NULL means they haven''t claimed payment yet.';
comment on column public.appointments.payment_proof_document_id is
  'Optional screenshot of the UPI payment confirmation, uploaded as a document.';
comment on column public.appointments.payment_verified_by is
  'The staff member who verified the payment came through on the hospital''s UPI app.';
comment on column public.appointments.payment_verified_at is
  'When a staff member confirmed the payment.';

-- Extend payment_status to include the new verification state.
alter table public.appointments
  drop constraint if exists appointments_payment_status_check;
alter table public.appointments
  add constraint appointments_payment_status_check
  check (payment_status in ('unpaid', 'payment_claimed', 'partially_paid', 'paid'));

-- Index for the reception "pending payment verification" queue.
create index if not exists idx_appointments_payment_claimed
  on public.appointments (hospital_id, payment_claimed_at desc)
  where payment_status = 'payment_claimed';
