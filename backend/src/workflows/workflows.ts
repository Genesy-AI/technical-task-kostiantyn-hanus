import { ActivityFailure, ApplicationFailure, proxyActivities, TimeoutFailure } from '@temporalio/workflow'
import { PHONE_PROVIDER_ERROR, PHONE_PROVIDERS } from '../phoneEnrichment/config'
import type {
  PhoneEnrichmentStatus,
  PhoneEnrichmentStep,
  PhoneLookupResult,
  PhoneProviderConfig,
} from '../phoneEnrichment/config'
import type * as activities from './activities'
import type { EmailVerificationStatus, VerifyEmailWorkflowInput } from './types'

// Calls an external verification provider: bounded per-attempt timeout and a retry cap,
// so a slow or failing provider ends in FAILED instead of retrying forever.
const { verifyEmail } = proxyActivities<typeof activities>({
  startToCloseTimeout: '30 seconds',
  retry: {
    maximumAttempts: 3,
    initialInterval: '1 second',
    backoffCoefficient: 2,
  },
})

// Local DB write: short timeout, retried a few times.
const { saveEmailVerificationStatus, savePhoneEnrichment } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 seconds',
  retry: { maximumAttempts: 5 },
})

export async function verifyEmailWorkflow({
  leadId,
  email,
}: VerifyEmailWorkflowInput): Promise<EmailVerificationStatus> {
  let status: EmailVerificationStatus
  try {
    status = (await verifyEmail(email)) ? 'VERIFIED' : 'INVALID'
  } catch (error) {
    if (!(error instanceof ActivityFailure)) throw error
    status = 'FAILED'
  }

  await saveEmailVerificationStatus(leadId, status)
  return status
}

// Each provider has its own task queue, so each can be rate limited separately (see worker.ts).
// There is deliberately no scheduleToCloseTimeout: waiting behind a rate limit is not a failure.
const lookupPhoneOn = ({ taskQueue, timeoutMs }: PhoneProviderConfig) =>
  proxyActivities<typeof activities>({
    taskQueue,
    // The request aborts itself after timeoutMs; the extra second covers the rest of the activity.
    startToCloseTimeout: timeoutMs + 1000,
    retry: {
      maximumAttempts: 3,
      initialInterval: '1 second',
      backoffCoefficient: 2,
    },
  }).lookupPhone

const describeFailure = ({ cause }: ActivityFailure): string => {
  if (cause instanceof ApplicationFailure && cause.type === PHONE_PROVIDER_ERROR) return cause.message
  return cause instanceof TimeoutFailure ? 'timed out' : 'unexpected error'
}

// Asks each provider in turn and stops at the first phone number. A provider that keeps failing
// does not stop the run, but then "nothing found" is reported as FAILED rather than NO_DATA.
export async function enrichPhoneWorkflow({ leadId }: { leadId: number }): Promise<PhoneEnrichmentStatus> {
  const steps: PhoneEnrichmentStep[] = []

  for (const provider of PHONE_PROVIDERS) {
    await savePhoneEnrichment(leadId, {
      status: 'PENDING',
      steps: [...steps, { provider: provider.id, outcome: 'RUNNING' }],
    })

    // Only the lookup may fail here. A failed save below is not the provider's fault.
    let result: PhoneLookupResult
    try {
      result = await lookupPhoneOn(provider)(provider.id, leadId)
    } catch (error) {
      if (!(error instanceof ActivityFailure)) throw error
      steps.push({ provider: provider.id, outcome: 'ERROR', reason: describeFailure(error) })
      continue
    }

    if (result.outcome === 'ALREADY_HAS_PHONE') {
      await savePhoneEnrichment(leadId, { status: 'FOUND', steps })
      return 'FOUND'
    }
    if (result.outcome === 'FOUND') {
      steps.push({ provider: provider.id, outcome: 'FOUND' })
      await savePhoneEnrichment(leadId, { status: 'FOUND', steps, phone: result.phone })
      return 'FOUND'
    }
    steps.push({ provider: provider.id, ...result })
  }

  const status = steps.some((step) => step.outcome === 'ERROR') ? 'FAILED' : 'NO_DATA'
  await savePhoneEnrichment(leadId, { status, steps })
  return status
}
