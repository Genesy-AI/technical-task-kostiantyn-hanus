export type LeadsEnrichPhonesInput = {
  leadIds: number[]
}

// Enrichment runs in the background; poll the leads for `phoneEnrichmentStatus`.
export type LeadsEnrichPhonesOutput = {
  startedCount: number
  // Leads that already have a phone number.
  skippedCount: number
  errors: Array<{
    leadId: number
    leadName: string
    error: string
  }>
}
