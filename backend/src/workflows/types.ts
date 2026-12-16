export type EmailVerificationStatus = 'PENDING' | 'VERIFIED' | 'INVALID' | 'FAILED'

export interface VerifyEmailWorkflowInput {
  leadId: number
  email: string
}
