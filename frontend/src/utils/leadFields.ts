import { normalizeCountryCode } from './countryCodes'
import type { LeadsBulkImportInput } from '../api/types/leads/bulkImport'

type ImportLead = LeadsBulkImportInput['leads'][number]
export type LeadFieldKey = keyof ImportLead
export type LeadFieldGroup = 'Person' | 'Company' | 'Contact'

type ParseResult<T> = { value: T } | { warning: string }

export type LeadField = {
  [K in LeadFieldKey]: {
    key: K
    label: string
    group: LeadFieldGroup
    required?: boolean
    // Converts a non-empty CSV value. A warning leaves the field blank but keeps the lead.
    // Text fields do not need one. Keep the rules in sync with backend/src/utils/leadImport.ts.
    parse?: (value: string) => ParseResult<NonNullable<ImportLead[K]>>
  }
}[LeadFieldKey]

const MAX_YEARS_AT_COMPANY = 80

const parsePhoneNumber = (value: string): ParseResult<string> => {
  const digits = value.replace(/x.*$/i, '').replace(/\D/g, '')
  return /^\+?[\d\s().-]+(x\d+)?$/i.test(value) && digits.length >= 7
    ? { value }
    : { warning: `Phone number "${value}" is not valid and will be left blank` }
}

const parseYearsAtCompany = (value: string): ParseResult<number> =>
  /^\d+$/.test(value) && Number(value) <= MAX_YEARS_AT_COMPANY
    ? { value: Number(value) }
    : {
        warning: `Years at company "${value}" must be a whole number from 0 to ${MAX_YEARS_AT_COMPANY} and will be left blank`,
      }

const parseLinkedinUrl = (value: string): ParseResult<string> => {
  const warning = `LinkedIn URL "${value}" is not a linkedin.com/in/ profile and will be left blank`
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`)
    const isHttp = url.protocol === 'https:' || url.protocol === 'http:'
    const isLinkedin = url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com')
    return isHttp && isLinkedin && /^\/in\/[^/]+/.test(url.pathname) ? { value: url.href } : { warning }
  } catch {
    return { warning }
  }
}

const DOMAIN = /^([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]$/

// Stored as a bare domain: "https://www.acme.com/about" becomes "acme.com".
const parseCompanyWebsite = (value: string): ParseResult<string> => {
  const warning = `Company website "${value}" is not valid and will be left blank`
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`)
    const isHttp = url.protocol === 'https:' || url.protocol === 'http:'
    const hostname = url.hostname.replace(/^www\./, '')
    return isHttp && DOMAIN.test(hostname) ? { value: hostname } : { warning }
  } catch {
    return { warning }
  }
}

// Every field that can be imported from CSV and used in message templates.
// Adding an entry here makes it available in both places. Keep entries of a group together.
export const LEAD_FIELDS: readonly LeadField[] = [
  { key: 'firstName', label: 'First name', group: 'Person', required: true },
  { key: 'lastName', label: 'Last name', group: 'Person', required: true },
  {
    key: 'countryCode',
    label: 'Country code',
    group: 'Person',
    // Only normalized here: an invalid code makes the whole row invalid, see parseCsv.
    parse: (value) => ({ value: normalizeCountryCode(value) }),
  },
  { key: 'jobTitle', label: 'Job title', group: 'Company' },
  { key: 'companyName', label: 'Company name', group: 'Company' },
  { key: 'companyWebsite', label: 'Company website', group: 'Company', parse: parseCompanyWebsite },
  { key: 'yearsAtCompany', label: 'Years at company', group: 'Company', parse: parseYearsAtCompany },
  { key: 'email', label: 'Email', group: 'Contact', required: true },
  { key: 'phoneNumber', label: 'Phone number', group: 'Contact', parse: parsePhoneNumber },
  { key: 'linkedinUrl', label: 'LinkedIn URL', group: 'Contact', parse: parseLinkedinUrl },
]

export const LEAD_FIELD_KEYS = LEAD_FIELDS.map((field) => field.key)
