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

// Takes the lead ID rather than its data, to keep personal details out of the workflow input.
export async function lookupPhone(providerId: PhoneProviderId, leadId: number): Promise<PhoneLookupResult> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } })
  if (!lead) throw ApplicationFailure.nonRetryable(`Lead ${leadId} no longer exists`)
  return lookupPhoneWithProvider(providerId, lead)
}

export async function savePhoneEnrichment(
  leadId: number,
  result: { status: PhoneEnrichmentStatus; steps: PhoneEnrichmentStep[]; phone?: string }
): Promise<void> {
  // updateMany, unlike update, does nothing when the lead was deleted in the meantime.
  await prisma.$transaction([
    prisma.lead.updateMany({
      where: { id: leadId },
      data: {
        phoneEnrichmentStatus: result.status,
        phoneEnrichmentSteps: result.steps as unknown as Prisma.InputJsonValue,
      },
    }),
    // Only fill a blank phone: a CSV import may have set one while the workflow was running.
    ...(result.phone
      ? [
          prisma.lead.updateMany({
            where: { id: leadId, OR: [{ phoneNumber: null }, { phoneNumber: '' }] },
            data: { phoneNumber: result.phone },
          }),
        ]
      : []),
  ])
}
