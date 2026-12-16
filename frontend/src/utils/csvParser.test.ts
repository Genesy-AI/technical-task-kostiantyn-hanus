import { describe, it, expect } from 'vitest'
import { parseCsv, isValidEmail } from './csvParser'
import { isValidCountryCode } from './countryCodes'
import { readFileSync } from 'fs'
import { resolve } from 'path'

describe('isValidEmail', () => {
  it('should return true for valid email addresses', () => {
    expect(isValidEmail('test@example.com')).toBe(true)
    expect(isValidEmail('user.name@domain.co.uk')).toBe(true)
    expect(isValidEmail('first.last+tag@example.org')).toBe(true)
    expect(isValidEmail('123@456.com')).toBe(true)
  })

  it('should return false for invalid email addresses', () => {
    expect(isValidEmail('')).toBe(false)
    expect(isValidEmail('invalid')).toBe(false)
    expect(isValidEmail('test@')).toBe(false)
    expect(isValidEmail('@example.com')).toBe(false)
    expect(isValidEmail('test.example.com')).toBe(false)
    expect(isValidEmail('test@.com')).toBe(false)
    expect(isValidEmail('test@example')).toBe(false)
  })
})

describe('parseCsv', () => {
  it('should throw error for empty content', () => {
    expect(() => parseCsv('')).toThrow('CSV content cannot be empty')
    expect(() => parseCsv('   ')).toThrow('CSV content cannot be empty')
  })

  it('should throw error for CSV with only headers', () => {
    const csv = 'firstName,lastName,email'
    expect(() => parseCsv(csv)).toThrow('CSV file appears to be empty or contains no valid data')
  })

  it('should throw error for malformed CSV content', () => {
    const malformedCsv = `firstName,lastName,email
"John,Doe,john@example.com,extra"field`
    expect(() => parseCsv(malformedCsv)).toThrow('CSV parsing failed')
  })

  it('should throw error for CSV with mismatched field count', () => {
    const mismatchedCsv = `firstName,lastName,email
John,Doe,john@example.com,ExtraField,AnotherExtra
Jane,Smith`
    expect(() => parseCsv(mismatchedCsv)).toThrow('CSV parsing failed')
  })

  it('should throw error for CSV with critical delimiter issues', () => {
    const noDelimiterCsv = `firstName lastName email
John Doe john@example.com`
    expect(() => parseCsv(noDelimiterCsv)).toThrow()
  })

  it('should parse valid CSV with all required fields', () => {
    const csv = `firstName,lastName,email,jobTitle,countryCode,companyName
John,Doe,john.doe@example.com,Developer,US,Tech Corp`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({
      firstName: 'John',
      lastName: 'Doe',
      email: 'john.doe@example.com',
      jobTitle: 'Developer',
      countryCode: 'US',
      companyName: 'Tech Corp',
      isValid: true,
      errors: [],
      warnings: [],
      rowIndex: 2,
    })
  })

  it('should handle missing required fields and mark as invalid', () => {
    const csv = `firstName,lastName,email
,Smith,john@example.com
John,,john@example.com
John,Smith,`

    const result = parseCsv(csv)

    expect(result).toHaveLength(3)

    expect(result[0].isValid).toBe(false)
    expect(result[0].errors).toContain('First name is required')

    expect(result[1].isValid).toBe(false)
    expect(result[1].errors).toContain('Last name is required')

    expect(result[2].isValid).toBe(false)
    expect(result[2].errors).toContain('Email is required')
  })

  it('should validate email format', () => {
    const csv = `firstName,lastName,email
John,Doe,invalid-email
Jane,Smith,jane@example.com`

    const result = parseCsv(csv)

    expect(result).toHaveLength(2)
    expect(result[0].isValid).toBe(false)
    expect(result[0].errors).toContain('Invalid email format')
    expect(result[1].isValid).toBe(true)
  })

  it('should handle CSV with quoted values', () => {
    const csv = `firstName,lastName,email,jobTitle
"John","Doe","john.doe@example.com","Software Engineer"`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].firstName).toBe('John')
    expect(result[0].lastName).toBe('Doe')
    expect(result[0].email).toBe('john.doe@example.com')
    expect(result[0].jobTitle).toBe('Software Engineer')
  })

  it('should skip empty rows', () => {
    const csv = `firstName,lastName,email
John,Doe,john@example.com
,,
Jane,Smith,jane@example.com`

    const result = parseCsv(csv)

    expect(result).toHaveLength(2)
    expect(result[0].firstName).toBe('John')
    expect(result[1].firstName).toBe('Jane')
  })

  it('should handle case-insensitive headers', () => {
    const csv = `FIRSTNAME,LASTNAME,EMAIL,JOBTITLE,COUNTRYCODE,COMPANYNAME
John,Doe,john@example.com,Developer,US,Tech Corp`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].firstName).toBe('John')
    expect(result[0].lastName).toBe('Doe')
    expect(result[0].email).toBe('john@example.com')
    expect(result[0].jobTitle).toBe('Developer')
  })

  it('should handle missing optional fields', () => {
    const csv = `firstName,lastName,email,jobTitle,countryCode
John,Doe,john@example.com,,`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].jobTitle).toBeUndefined()
    expect(result[0].countryCode).toBeUndefined()
    expect(result[0].isValid).toBe(true)
  })

  it('should preserve row index correctly', () => {
    const csv = `firstName,lastName,email
John,Doe,john@example.com
Jane,Smith,jane@example.com
Bob,Johnson,bob@example.com`

    const result = parseCsv(csv)

    expect(result).toHaveLength(3)
    expect(result[0].rowIndex).toBe(2)
    expect(result[1].rowIndex).toBe(3)
    expect(result[2].rowIndex).toBe(4)
  })

  it('should handle multiple validation errors per lead', () => {
    const csv = `firstName,lastName,email
 , ,invalid-email`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].isValid).toBe(false)
    expect(result[0].errors).toHaveLength(3)
    expect(result[0].errors).toContain('First name is required')
    expect(result[0].errors).toContain('Last name is required')
    expect(result[0].errors).toContain('Invalid email format')
  })

  it('should handle extra columns not in header mapping', () => {
    const csv = `firstName,lastName,email,unknownColumn
John,Doe,john@example.com,someValue`

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].firstName).toBe('John')
    expect(result[0].lastName).toBe('Doe')
    expect(result[0].email).toBe('john@example.com')
    expect(result[0].isValid).toBe(true)
  })

  it('should handle mixed valid and invalid leads', () => {
    const csv = `firstName,lastName,email
John,Doe,john@example.com
,Smith,invalid-email
Jane,Johnson,jane@example.com`

    const result = parseCsv(csv)

    expect(result).toHaveLength(3)
    expect(result[0].isValid).toBe(true)
    expect(result[1].isValid).toBe(false)
    expect(result[1].errors).toContain('First name is required')
    expect(result[1].errors).toContain('Invalid email format')
    expect(result[2].isValid).toBe(true)
  })

  it('should handle whitespace in fields', () => {
    const csv = `firstName,lastName,email
 John , Doe , john@example.com `

    const result = parseCsv(csv)

    expect(result).toHaveLength(1)
    expect(result[0].firstName).toBe('John')
    expect(result[0].lastName).toBe('Doe')
    expect(result[0].email).toBe('john@example.com')
    expect(result[0].isValid).toBe(true)
  })
})

describe('parseCsv country code validation', () => {
  const header = 'firstName,lastName,email,countryCode'

  it('normalizes a valid country code to uppercase', () => {
    const [lead] = parseCsv(`${header}\nJohn,Doe,john@example.com, us `)

    expect(lead.countryCode).toBe('US')
    expect(lead.isValid).toBe(true)
  })

  it.each(['XXX', '12', 'ZZ', 'U'])('marks a row with invalid country code "%s" as invalid', (code) => {
    const [lead] = parseCsv(`${header}\nJohn,Doe,john@example.com,${code}`)

    expect(lead.isValid).toBe(false)
    expect(lead.errors).toContain(`Invalid country code "${code}"`)
  })

  it('accepts a row without a country code', () => {
    const [lead] = parseCsv(`${header}\nJohn,Doe,john@example.com,`)

    expect(lead.countryCode).toBeUndefined()
    expect(lead.isValid).toBe(true)
  })

  it('rejects every invalid country code in docs/leads-with-errors.csv', () => {
    const content = readFileSync(resolve(__dirname, '../../../docs/leads-with-errors.csv'), 'utf8')

    const leads = parseCsv(content)
    const byRow = (row: number) => leads.find((lead) => lead.rowIndex === row)!

    for (const row of [6, 11, 14, 16, 18]) {
      expect(byRow(row).isValid).toBe(false)
      expect(byRow(row).errors.some((error) => error.startsWith('Invalid country code'))).toBe(true)
    }
    for (const lead of leads.filter((l) => l.isValid)) {
      expect(lead.countryCode === undefined || isValidCountryCode(lead.countryCode)).toBe(true)
    }
  })
})

describe('parseCsv phone, years at company and LinkedIn fields', () => {
  const header = 'firstName,lastName,email,phoneNumber,yearsAtCompany,linkedinUrl'
  const parseRow = (values: string) => parseCsv(`${header}\nAda,Lovelace,ada@example.com,${values}`)[0]

  it('should parse the new fields', () => {
    expect(parseRow('+1-280-754-0462x2154,4,https://www.linkedin.com/in/ada')).toMatchObject({
      phoneNumber: '+1-280-754-0462x2154',
      yearsAtCompany: 4,
      linkedinUrl: 'https://www.linkedin.com/in/ada',
      isValid: true,
      warnings: [],
    })
  })

  it('should accept spaced and differently cased headers', () => {
    const [lead] = parseCsv(
      'First Name,Last Name,Email,Phone Number,Years at Company,LinkedIn URL\nAda,Lovelace,ada@example.com,555-123-4567,3,linkedin.com/in/ada'
    )
    expect(lead).toMatchObject({
      phoneNumber: '555-123-4567',
      yearsAtCompany: 3,
      linkedinUrl: 'https://linkedin.com/in/ada',
    })
  })

  it('should keep 0 years', () => {
    expect(parseRow(',0,').yearsAtCompany).toBe(0)
  })

  it('should leave blank values undefined without warnings', () => {
    const lead = parseRow(',,')
    expect(lead.phoneNumber).toBeUndefined()
    expect(lead.yearsAtCompany).toBeUndefined()
    expect(lead.linkedinUrl).toBeUndefined()
    expect(lead.warnings).toEqual([])
  })

  it('should drop invalid values with a warning and keep the lead valid', () => {
    const lead = parseRow('3.47E+09,abc,javascript:alert(1)//linkedin.com/in/ada')
    expect(lead.isValid).toBe(true)
    expect(lead.errors).toEqual([])
    expect(lead.warnings).toHaveLength(3)
    expect(lead.phoneNumber).toBeUndefined()
    expect(lead.yearsAtCompany).toBeUndefined()
    expect(lead.linkedinUrl).toBeUndefined()
  })

  it.each(['-1', '81', '2.5'])('should reject %s years', (years) => {
    expect(parseRow(`,${years},`).yearsAtCompany).toBeUndefined()
  })

  it.each([
    'https://linkedin.com.evil.com/in/ada',
    'https://linkedin.com@evil.com/in/ada',
    'https://linkedin.com/company/acme',
  ])('should reject LinkedIn URL %s', (url) => {
    expect(parseRow(`,,${url}`).linkedinUrl).toBeUndefined()
  })

  it('should not read yearsInRole as years at company', () => {
    const [lead] = parseCsv('firstName,lastName,email,yearsInRole\nAda,Lovelace,ada@example.com,5')
    expect(lead.yearsAtCompany).toBeUndefined()
  })
})

describe('parseCsv company website', () => {
  const parseWebsite = (value: string) =>
    parseCsv(`firstName,lastName,email,Company Website\nAda,Lovelace,ada@example.com,${value}`)[0]

  it.each(['acme.com', 'https://www.acme.com/about', 'WWW.ACME.COM'])('stores %s as a bare domain', (value) => {
    expect(parseWebsite(value)).toMatchObject({ companyWebsite: 'acme.com', isValid: true, warnings: [] })
  })

  it('leaves an invalid website blank with a warning', () => {
    const lead = parseWebsite('n/a')
    expect(lead.companyWebsite).toBeUndefined()
    expect(lead.isValid).toBe(true)
    expect(lead.warnings).toEqual(['Company website "n/a" is not valid and will be left blank'])
  })
})
