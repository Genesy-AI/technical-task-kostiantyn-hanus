import type { EmailVerificationStatus } from '../../../utils/emailVerification'
import type { PhoneEnrichmentStatus, PhoneEnrichmentStep } from '../../../utils/phoneEnrichment'

export type LeadsGetManyInput = undefined

export type LeadsGetManyOutput = {
  id: number
  createdAt: string
  updatedAt: string
  firstName: string
  lastName: string | null
  email: string | null
  jobTitle: string | null
  countryCode: string | null
  companyName: string | null
  companyWebsite: string | null
  phoneNumber: string | null
  yearsAtCompany: number | null
  linkedinUrl: string | null
  message: string | null
  emailVerified: boolean | null
  emailVerificationStatus: EmailVerificationStatus | null
  phoneEnrichmentStatus: PhoneEnrichmentStatus | null
  phoneEnrichmentSteps: PhoneEnrichmentStep[] | null
}[]
