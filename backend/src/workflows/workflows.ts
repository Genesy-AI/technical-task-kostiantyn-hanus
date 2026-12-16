import { ActivityFailure, proxyActivities } from '@temporalio/workflow'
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
const { saveEmailVerificationStatus } = proxyActivities<typeof activities>({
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
