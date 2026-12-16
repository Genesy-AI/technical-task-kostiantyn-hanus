export interface Lead {
  firstName: string
  lastName?: string | null
  email?: string | null
  jobTitle?: string | null
  companyName?: string | null
  companyWebsite?: string | null
  countryCode?: string | null
  phoneNumber?: string | null
  yearsAtCompany?: number | null
  linkedinUrl?: string | null
}

export function generateMessageFromTemplate(template: string, lead: Lead): string {
  const availableFields = new Map<string, string | number | null | undefined>([
    ['firstName', lead.firstName],
    ['lastName', lead.lastName],
    ['email', lead.email],
    ['jobTitle', lead.jobTitle],
    ['companyName', lead.companyName],
    ['companyWebsite', lead.companyWebsite],
    ['countryCode', lead.countryCode],
    ['phoneNumber', lead.phoneNumber],
    ['yearsAtCompany', lead.yearsAtCompany],
    ['linkedinUrl', lead.linkedinUrl],
  ])

  // A single pass with a callback inserts values literally, even if they contain "$&" or "{email}".
  return template.replace(/\{(\w+)\}/g, (_placeholder, fieldName: string) => {
    if (!availableFields.has(fieldName)) {
      throw new Error(`Unknown field in template: ${fieldName}`)
    }

    const value = availableFields.get(fieldName)
    if (value === null || value === undefined || value === '') {
      throw new Error(`Missing required field: ${fieldName}`)
    }

    return String(value)
  })
}
