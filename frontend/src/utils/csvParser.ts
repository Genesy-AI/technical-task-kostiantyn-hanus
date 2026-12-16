import Papa from 'papaparse'
import { isValidCountryCode } from './countryCodes'
import type { LeadsBulkImportInput } from '../api/types/leads/bulkImport'
import { LEAD_FIELDS } from './leadFields'

export type CsvLead = LeadsBulkImportInput['leads'][number] & {
  isValid: boolean
  errors: string[]
  // Optional values that were dropped. The lead can still be imported.
  warnings: string[]
  rowIndex: number
}

// Headers match field keys regardless of case, spaces and punctuation.
const normalizeHeader = (header: string) => header.toLowerCase().replace(/[^a-z]/g, '')
const FIELDS_BY_HEADER = new Map(LEAD_FIELDS.map((field) => [normalizeHeader(field.key), field]))

export const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

export const parseCsv = (content: string): CsvLead[] => {
  if (!content?.trim()) {
    throw new Error('CSV content cannot be empty')
  }

  const parseResult = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transform: (value) => value.trim(),
    transformHeader: (header) => header.trim().toLowerCase(),
    quoteChar: '"',
  })

  if (parseResult.errors.length > 0) {
    const criticalErrors = parseResult.errors.filter(
      (error) => error.type === 'Delimiter' || error.type === 'Quotes' || error.type === 'FieldMismatch'
    )
    if (criticalErrors.length > 0) {
      throw new Error(`CSV parsing failed: ${criticalErrors[0].message}`)
    }
  }

  if (!parseResult.data || parseResult.data.length === 0) {
    throw new Error('CSV file appears to be empty or contains no valid data')
  }

  const data: CsvLead[] = []

  parseResult.data.forEach((row, index) => {
    if (Object.values(row).every((value) => !value)) return

    const lead: Partial<CsvLead> = { rowIndex: index + 2 }
    const warnings: string[] = []

    Object.entries(row).forEach(([header, value]) => {
      const field = FIELDS_BY_HEADER.get(normalizeHeader(header))
      const trimmedValue = value?.trim()
      if (!field || !trimmedValue) return

      const result = field.parse ? field.parse(trimmedValue) : { value: trimmedValue }
      if ('warning' in result) {
        warnings.push(result.warning)
      } else {
        Object.assign(lead, { [field.key]: result.value })
      }
    })

    const errors: string[] = []
    if (!lead.firstName?.trim()) {
      errors.push('First name is required')
    }
    if (!lead.lastName?.trim()) {
      errors.push('Last name is required')
    }
    if (!lead.email?.trim()) {
      errors.push('Email is required')
    } else if (!isValidEmail(lead.email)) {
      errors.push('Invalid email format')
    }
    if (lead.countryCode && !isValidCountryCode(lead.countryCode)) {
      errors.push(`Invalid country code "${lead.countryCode}"`)
    }

    data.push({
      ...lead,
      firstName: lead.firstName || '',
      lastName: lead.lastName || '',
      email: lead.email || '',
      isValid: errors.length === 0,
      errors,
      warnings,
    } as CsvLead)
  })

  return data
}
