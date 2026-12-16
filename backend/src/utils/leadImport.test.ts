import { describe, it, expect } from 'vitest'
import { getBlankFieldUpdates, isSameEmail, mergeDuplicateLeads, normalizeLead } from './leadImport'

const base = { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }

describe('normalizeLead', () => {
  it('trims text and turns missing optional fields into null', () => {
    expect(
      normalizeLead({ firstName: ' Ada ', lastName: ' Lovelace', email: 'ada@example.com ', jobTitle: ' ' })
    ).toEqual({
      ...base,
      jobTitle: null,
      countryCode: null,
      companyName: null,
      companyWebsite: null,
      phoneNumber: null,
      yearsAtCompany: null,
      linkedinUrl: null,
    })
  })

  it('stores the company website as a bare domain', () => {
    expect(normalizeLead({ ...base, companyWebsite: 'https://www.acme.com/about' }).companyWebsite).toBe('acme.com')
    expect(normalizeLead({ ...base, companyWebsite: 'n/a' }).companyWebsite).toBeNull()
  })

  it('uppercases the country code', () => {
    expect(normalizeLead({ ...base, countryCode: ' es ' }).countryCode).toBe('ES')
  })

  it.each(['+1-280-754-0462x2154', '(731)123-9702', '063.430.8860x4762', '7549075690'])(
    'accepts phone %s',
    (phone) => {
      expect(normalizeLead({ ...base, phoneNumber: ` ${phone} ` }).phoneNumber).toBe(phone)
    }
  )

  it.each(['3.47E+09', '12345', 'call me', 7549075690])('drops invalid phone %s', (phone) => {
    expect(normalizeLead({ ...base, phoneNumber: phone }).phoneNumber).toBeNull()
  })

  it.each([
    [0, 0],
    [80, 80],
    ['7', 7],
  ])('accepts years %s', (years, expected) => {
    expect(normalizeLead({ ...base, yearsAtCompany: years }).yearsAtCompany).toBe(expected)
  })

  it.each([-1, 81, 2.5, 'abc', '', ' ', true, null])('drops invalid years %s', (years) => {
    expect(normalizeLead({ ...base, yearsAtCompany: years }).yearsAtCompany).toBeNull()
  })

  it.each([
    ['https://www.linkedin.com/in/ada', 'https://www.linkedin.com/in/ada'],
    ['linkedin.com/in/ada', 'https://linkedin.com/in/ada'],
    ['http://es.linkedin.com/in/ada/', 'http://es.linkedin.com/in/ada/'],
  ])('accepts LinkedIn URL %s', (url, expected) => {
    expect(normalizeLead({ ...base, linkedinUrl: url }).linkedinUrl).toBe(expected)
  })

  it.each([
    'javascript:alert(1)//linkedin.com/in/ada',
    'https://linkedin.com.evil.com/in/ada',
    'https://evillinkedin.com/in/ada',
    'https://linkedin.com@evil.com/in/ada',
    'ftp://linkedin.com/in/ada',
    'https://linkedin.com/company/acme',
    'https://linkedin.com/in/',
    'ada',
  ])('drops invalid LinkedIn URL %s', (url) => {
    expect(normalizeLead({ ...base, linkedinUrl: url }).linkedinUrl).toBeNull()
  })
})

describe('getBlankFieldUpdates', () => {
  const existing = normalizeLead({ ...base, jobTitle: 'CTO', yearsAtCompany: 0 })

  it('fills blank fields and never overwrites existing values, including 0', () => {
    const incoming = normalizeLead({
      ...base,
      jobTitle: 'CEO',
      yearsAtCompany: 5,
      phoneNumber: '555-123-4567',
    })
    expect(getBlankFieldUpdates(existing, incoming)).toEqual({ phoneNumber: '555-123-4567' })
  })

  it('fills fields stored as an empty string', () => {
    const incoming = normalizeLead({ ...base, companyName: 'Acme' })
    expect(getBlankFieldUpdates({ ...existing, companyName: '' }, incoming)).toEqual({ companyName: 'Acme' })
  })

  it('returns nothing when the incoming lead adds no data', () => {
    expect(getBlankFieldUpdates(existing, normalizeLead(base))).toEqual({})
  })
})

describe('isSameEmail', () => {
  it('ignores case and padding', () => {
    expect(isSameEmail('Ada@Example.com ', 'ada@example.com')).toBe(true)
    expect(isSameEmail('ada@example.com', 'ada@other.com')).toBe(false)
  })
})

describe('mergeDuplicateLeads', () => {
  it('merges rows with the same name and email, keeping first values and filling blanks', () => {
    const merged = mergeDuplicateLeads([
      normalizeLead({ ...base, jobTitle: 'CTO' }),
      normalizeLead({ firstName: 'Bob', lastName: 'Ray', email: 'bob@example.com' }),
      normalizeLead({
        firstName: 'ADA',
        lastName: 'lovelace',
        email: 'Ada@Example.com',
        jobTitle: 'CEO',
        yearsAtCompany: 3,
      }),
    ])
    expect(merged).toEqual([
      normalizeLead({ ...base, jobTitle: 'CTO', yearsAtCompany: 3 }),
      normalizeLead({ firstName: 'Bob', lastName: 'Ray', email: 'bob@example.com' }),
    ])
  })

  it('keeps people who share only a name or only an email', () => {
    const leads = [
      normalizeLead(base),
      normalizeLead({ ...base, email: 'other@example.com' }),
      normalizeLead({ ...base, firstName: 'Bob' }),
    ]
    expect(mergeDuplicateLeads(leads)).toEqual(leads)
  })
})
