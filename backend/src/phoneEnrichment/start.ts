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
  const leads = await prisma.lead.findMany({ where: { id: { in: leadIds } } })
  if (leads.length === 0) return null

  const leadsToEnrich = leads.filter((lead) => !lead.phoneNumber)

  // Mark as pending before starting, so the UI shows progress right away. Leads already pending keep
  // their progress. SQL "!=" never matches NULL, hence the explicit null case.
  await prisma.lead.updateMany({
    where: {
      id: { in: leadsToEnrich.map((lead) => lead.id) },
      OR: [{ phoneEnrichmentStatus: null }, { phoneEnrichmentStatus: { not: 'PENDING' } }],
    },
    data: { phoneEnrichmentStatus: 'PENDING', phoneEnrichmentSteps: [] },
  })

  const starts = await Promise.allSettled(
    leadsToEnrich.map((lead) =>
      client.workflow.start(enrichPhoneWorkflow, {
        taskQueue: 'myQueue',
        // One enrichment per lead at a time: a repeated request joins the running workflow. Pending
        // leads are started too, so one whose workflow was lost recovers on the next request.
        workflowId: `enrich-phone-${lead.id}`,
        workflowIdConflictPolicy: 'USE_EXISTING',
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
