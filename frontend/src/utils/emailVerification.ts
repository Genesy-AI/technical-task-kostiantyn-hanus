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

export type VerificationProgress = {
  // Leads seen as PENDING on the previous poll.
  pendingIds: Set<number>
  // Outcomes of leads that finished since the batch started.
  finished: VerificationSummary
}

export const emptyVerificationProgress = (): VerificationProgress => ({
  pendingIds: new Set(),
  finished: { verified: 0, invalid: 0, failed: 0 },
})

// Accumulates outcomes across polls and returns a summary only once no lead is pending anymore,
// so the user gets one "finished" message per batch instead of one per poll.
export const trackVerificationProgress = (
  state: VerificationProgress,
  leads: LeadVerification[]
): { state: VerificationProgress; summary: VerificationSummary | null } => {
  const finished = { ...state.finished }
  for (const lead of leads) {
    if (!state.pendingIds.has(lead.id)) continue
    if (lead.emailVerificationStatus === 'VERIFIED') finished.verified += 1
    else if (lead.emailVerificationStatus === 'INVALID') finished.invalid += 1
    else if (lead.emailVerificationStatus === 'FAILED') finished.failed += 1
  }

  const pendingIds = new Set(
    leads.filter((lead) => lead.emailVerificationStatus === 'PENDING').map((lead) => lead.id)
  )
  const finishedCount = finished.verified + finished.invalid + finished.failed

  if (pendingIds.size === 0 && finishedCount > 0) {
    return { state: emptyVerificationProgress(), summary: finished }
  }
  return { state: { pendingIds, finished }, summary: null }
}
