export type LeadsVerifyEmailsInput = {
  leadIds: number[]
}

// Verification runs in the background; poll the leads for `emailVerificationStatus`.
export type LeadsVerifyEmailsOutput = {
  startedCount: number
  errors: Array<{
    leadId: number
    leadName: string
    error: string
  }>
}
