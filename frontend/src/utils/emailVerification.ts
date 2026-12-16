import { BatchProgress, trackBatchProgress } from './batchProgress'

export type EmailVerificationStatus = 'PENDING' | 'VERIFIED' | 'INVALID' | 'FAILED'

type LeadVerification = {
  id: number
  emailVerificationStatus: EmailVerificationStatus | null
  emailVerified: boolean | null
}

export const getEmailVerificationBadge = (lead: LeadVerification): { icon: string; label: string } => {
  if (lead.emailVerificationStatus === 'PENDING') return { icon: '⏳', label: 'Verifying email…' }
  if (lead.emailVerificationStatus === 'FAILED') return { icon: '⚠️', label: 'Verification failed, try again' }
  if (lead.emailVerified === true) return { icon: '✅', label: 'Email verified' }
  if (lead.emailVerified === false) return { icon: '❌', label: 'Email invalid' }
  return { icon: '❓', label: 'Email not verified yet' }
}

export const hasPendingVerification = (leads: LeadVerification[] | undefined): boolean =>
  !!leads?.some((lead) => lead.emailVerificationStatus === 'PENDING')

export type VerificationSummary = { verified: number; invalid: number; failed: number }

export type VerificationProgress = BatchProgress<keyof VerificationSummary>

export const emptyVerificationProgress = (): VerificationProgress => ({
  pendingIds: new Set(),
  finished: { verified: 0, invalid: 0, failed: 0 },
})

const PROGRESS_STATES = {
  PENDING: 'pending',
  VERIFIED: 'verified',
  INVALID: 'invalid',
  FAILED: 'failed',
} as const

export const trackVerificationProgress = (state: VerificationProgress, leads: LeadVerification[]) =>
  trackBatchProgress(
    state,
    leads,
    (lead) => lead.emailVerificationStatus && PROGRESS_STATES[lead.emailVerificationStatus]
  )
