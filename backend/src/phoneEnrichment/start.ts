import type { Client } from '@temporalio/client'
import { prisma } from '../db'
import { enrichPhoneWorkflow } from '../workflows'

export interface StartPhoneEnrichmentResult {
  startedCount: number
  // Leads that already have a phone number.
  skippedCount: number
  errors: Array<{ leadId: number; leadName: string; error: string }>
}

// Starts one background workflow per lead without a phone. Returns null when no lead matches the IDs.
export async function startPhoneEnrichment(
  client: Client,
  leadIds: number[]
): Promise<StartPhoneEnrichmentResult | null> {
  // Claim the leads before starting, so the UI shows progress right away. Leads already pending keep
  // their progress. SQL "!=" never matches NULL, hence the explicit null case.
  const claimed = await prisma.lead.updateManyAndReturn({
    where: {
      id: { in: leadIds },
      AND: [
        { OR: [{ phoneNumber: null }, { phoneNumber: '' }] },
        { OR: [{ phoneEnrichmentStatus: null }, { phoneEnrichmentStatus: { not: 'PENDING' } }] },
      ],
    },
    data: { phoneEnrichmentStatus: 'PENDING', phoneEnrichmentSteps: [] },
    select: { id: true },
  })
  const claimedIds = new Set(claimed.map((lead) => lead.id))

  const leads = await prisma.lead.findMany({ where: { id: { in: leadIds } } })
  if (leads.length === 0) return null
  const leadsToEnrich = leads.filter((lead) => !lead.phoneNumber)

  const starts = await Promise.allSettled(
    leadsToEnrich.map((lead) =>
      client.workflow.start(enrichPhoneWorkflow, {
        taskQueue: 'myQueue',
        // The fixed ID allows only one enrichment per lead at a time.
        workflowId: `enrich-phone-${lead.id}`,
        // A lead we did not claim is being enriched: join that run, or replace it if it was lost.
        // A lead we claimed has no run, or one that saved its result and is just closing. Joining
        // that one would leave the lead pending forever, so end it and start a new run.
        workflowIdConflictPolicy: claimedIds.has(lead.id) ? 'TERMINATE_EXISTING' : 'USE_EXISTING',
        args: [{ leadId: lead.id }],
      })
    )
  )

  const errors: StartPhoneEnrichmentResult['errors'] = []
  for (const [index, start] of starts.entries()) {
    if (start.status === 'fulfilled') continue
    const lead = leadsToEnrich[index]
    errors.push({
      leadId: lead.id,
      leadName: `${lead.firstName} ${lead.lastName}`.trim(),
      error: start.reason instanceof Error ? start.reason.message : 'Unknown error',
    })
    await prisma.lead.updateMany({ where: { id: lead.id }, data: { phoneEnrichmentStatus: 'FAILED' } })
  }

  return {
    startedCount: leadsToEnrich.length - errors.length,
    skippedCount: leads.length - leadsToEnrich.length,
    errors,
  }
}
