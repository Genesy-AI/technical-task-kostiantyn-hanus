import { BatchProgress, trackBatchProgress } from './batchProgress'

export type PhoneEnrichmentStatus = 'PENDING' | 'FOUND' | 'NO_DATA' | 'FAILED'

// In the order they are tried. Keep in sync with backend/src/phoneEnrichment/config.ts.
const PROVIDER_NAMES = {
  orion: 'Orion Connect',
  astra: 'Astra Dialer',
  nimbus: 'Nimbus Lookup',
} as const
const PROVIDER_COUNT = Object.keys(PROVIDER_NAMES).length

export type PhoneEnrichmentStep = {
  provider: keyof typeof PROVIDER_NAMES
  outcome: 'RUNNING' | 'FOUND' | 'NOT_FOUND' | 'SKIPPED' | 'ERROR'
  reason?: string
}

export type LeadPhoneEnrichment = {
  id: number
  phoneNumber: string | null
  phoneEnrichmentStatus: PhoneEnrichmentStatus | null
  phoneEnrichmentSteps: PhoneEnrichmentStep[] | null
}

const OUTCOME_LABELS: Record<PhoneEnrichmentStep['outcome'], string> = {
  RUNNING: 'searching…',
  FOUND: 'phone found',
  NOT_FOUND: 'no phone found',
  SKIPPED: 'skipped',
  ERROR: 'failed',
}

const describeStep = ({ provider, outcome, reason }: PhoneEnrichmentStep) =>
  `${PROVIDER_NAMES[provider]}: ${OUTCOME_LABELS[outcome]}${reason ? ` (${reason})` : ''}`

export type PhoneCell = {
  text: string
  // What each provider answered, one per line. Empty when no search ran.
  title: string
  tone: 'default' | 'pending' | 'muted' | 'error'
}

export const getPhoneCell = (lead: LeadPhoneEnrichment): PhoneCell => {
  const steps = lead.phoneEnrichmentSteps ?? []
  const title = steps.map(describeStep).join('\n')

  if (lead.phoneNumber) return { text: lead.phoneNumber, title, tone: 'default' }

  switch (lead.phoneEnrichmentStatus) {
    case 'PENDING': {
      const running = steps.find((step) => step.outcome === 'RUNNING')
      const text = running
        ? `Searching ${PROVIDER_NAMES[running.provider]} (${steps.length}/${PROVIDER_COUNT})…`
        : 'Starting search…'
      return { text, title, tone: 'pending' }
    }
    case 'NO_DATA':
      return { text: 'No data found', title, tone: 'muted' }
    case 'FAILED':
      return { text: 'Failed, try again', title, tone: 'error' }
    default:
      return { text: '-', title, tone: 'default' }
  }
}

export const hasPendingPhoneEnrichment = (leads: LeadPhoneEnrichment[] | undefined): boolean =>
  !!leads?.some((lead) => lead.phoneEnrichmentStatus === 'PENDING')

export type PhoneProgress = BatchProgress<'found' | 'noData' | 'failed'>

export const emptyPhoneProgress = (): PhoneProgress => ({
  pendingIds: new Set(),
  finished: { found: 0, noData: 0, failed: 0 },
})

const PROGRESS_STATES = { PENDING: 'pending', FOUND: 'found', NO_DATA: 'noData', FAILED: 'failed' } as const

export const trackPhoneProgress = (state: PhoneProgress, leads: LeadPhoneEnrichment[]) =>
  trackBatchProgress(
    state,
    leads,
    (lead) => lead.phoneEnrichmentStatus && PROGRESS_STATES[lead.phoneEnrichmentStatus]
  )
