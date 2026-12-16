import type { Prisma } from '@prisma/client'
import { ApplicationFailure } from '@temporalio/common'
import { prisma } from '../../db'
import type {
  PhoneEnrichmentStatus,
  PhoneEnrichmentStep,
  PhoneLookupResult,
  PhoneProviderId,
} from '../../phoneEnrichment/config'
import { lookupPhoneWithProvider } from '../../phoneEnrichment/providers'

// Takes the lead ID rather than its data, so names and emails stay out of Temporal's history.
// The phone that was found is recorded there.
export async function lookupPhone(providerId: PhoneProviderId, leadId: number): Promise<PhoneLookupResult> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } })
  if (!lead) throw ApplicationFailure.nonRetryable(`Lead ${leadId} no longer exists`)
  if (lead.phoneNumber) return { outcome: 'ALREADY_HAS_PHONE' }
  return lookupPhoneWithProvider(providerId, lead)
}

export async function savePhoneEnrichment(
  leadId: number,
  result: { status: PhoneEnrichmentStatus; steps: PhoneEnrichmentStep[]; phone?: string }
): Promise<void> {
  let { steps } = result

  // updateMany, unlike update, does nothing when the lead was deleted in the meantime.
  if (result.phone) {
    const { count } = await prisma.lead.updateMany({
      where: {
        id: leadId,
        // Only fill a blank phone: a CSV import may have set one while the workflow was running.
        // Matching the same phone keeps this correct when Temporal runs the activity again.
        OR: [{ phoneNumber: null }, { phoneNumber: '' }, { phoneNumber: result.phone }],
      },
      data: { phoneNumber: result.phone },
    })
    // The stored phone is not the provider's, so do not name the provider as its source.
    if (count === 0) steps = steps.filter((step) => step.outcome !== 'FOUND')
  }

  // Written last, so a lead is never marked FOUND before its phone is there.
  await prisma.lead.updateMany({
    where: { id: leadId },
    data: {
      phoneEnrichmentStatus: result.status,
      phoneEnrichmentSteps: steps as unknown as Prisma.InputJsonValue,
    },
  })
}
