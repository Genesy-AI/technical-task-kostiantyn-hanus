import { normalizeWebsite } from '../phoneEnrichment/companyWebsite'
import { normalizeCountryCode } from './countryCodes'

export interface ImportLead {
  firstName: string
  lastName: string
  email: string
  jobTitle: string | null
  countryCode: string | null
  companyName: string | null
  companyWebsite: string | null
  phoneNumber: string | null
  yearsAtCompany: number | null
  linkedinUrl: string | null
}

type OptionalLeadFields = Omit<ImportLead, 'firstName' | 'lastName' | 'email'>

const MAX_YEARS_AT_COMPANY = 80

const parseText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

// Digits with common separators and an optional "x123" extension. Stored as written.
export const parsePhoneNumber = (value: unknown): string | null => {
  const phone = parseText(value)
  if (!phone || !/^\+?[\d\s().-]+(x\d+)?$/i.test(phone)) return null
  return phone.replace(/x.*$/i, '').replace(/\D/g, '').length >= 7 ? phone : null
}

const parseYearsAtCompany = (value: unknown): number | null => {
  const text = typeof value === 'number' ? String(value) : parseText(value)
  if (!text || !/^\d+$/.test(text)) return null
  const years = Number(text)
  return years <= MAX_YEARS_AT_COMPANY ? years : null
}

// The UI renders this value as a link, so only http(s) LinkedIn profile URLs may be stored.
const parseLinkedinUrl = (value: unknown): string | null => {
  const text = parseText(value)
  if (!text) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`)
    const isHttp = url.protocol === 'https:' || url.protocol === 'http:'
    const isLinkedin = url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com')
    return isHttp && isLinkedin && /^\/in\/[^/]+/.test(url.pathname) ? url.href : null
  } catch {
    return null
  }
}

// Parsers for every optional field that can be set by import. Invalid values become null.
const OPTIONAL_FIELD_PARSERS: { [K in keyof OptionalLeadFields]: (value: unknown) => OptionalLeadFields[K] } =
  {
    jobTitle: parseText,
    countryCode: normalizeCountryCode,
    companyName: parseText,
    companyWebsite: normalizeWebsite,
    phoneNumber: parsePhoneNumber,
    yearsAtCompany: parseYearsAtCompany,
    linkedinUrl: parseLinkedinUrl,
  }

const OPTIONAL_FIELDS = Object.keys(OPTIONAL_FIELD_PARSERS) as Array<keyof OptionalLeadFields>

// Expects firstName, lastName, email and countryCode to have been checked already.
export const normalizeLead = (
  raw: { firstName: string; lastName: string; email: string } & Partial<
    Record<keyof OptionalLeadFields, unknown>
  >
): ImportLead => ({
  firstName: raw.firstName.trim(),
  lastName: raw.lastName.trim(),
  email: raw.email.trim(),
  ...(Object.fromEntries(
    OPTIONAL_FIELDS.map((field) => [field, OPTIONAL_FIELD_PARSERS[field](raw[field])])
  ) as unknown as OptionalLeadFields),
})

// Optional values the incoming lead can add to an existing one, without overwriting anything.
export const getBlankFieldUpdates = (
  existing: OptionalLeadFields,
  incoming: OptionalLeadFields
): Partial<OptionalLeadFields> =>
  Object.fromEntries(
    OPTIONAL_FIELDS.filter(
      (field) => (existing[field] === null || existing[field] === '') && incoming[field] !== null
    ).map((field) => [field, incoming[field]])
  )

export const isSameEmail = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

export const getNameKey = (lead: { firstName: string; lastName: string }): string =>
  `${lead.firstName.trim().toLowerCase()}_${lead.lastName.trim().toLowerCase()}`

// Merges rows of one import that describe the same person (same name and email).
// The first row wins; later rows only fill its blank fields.
export const mergeDuplicateLeads = (leads: ImportLead[]): ImportLead[] => {
  const merged = new Map<string, ImportLead>()
  for (const lead of leads) {
    const key = `${getNameKey(lead)}_${lead.email.toLowerCase()}`
    const first = merged.get(key)
    merged.set(key, first ? { ...first, ...getBlankFieldUpdates(first, lead) } : lead)
  }
  return [...merged.values()]
}
