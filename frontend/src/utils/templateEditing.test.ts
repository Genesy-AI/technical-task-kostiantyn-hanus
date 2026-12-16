import { describe, it, expect } from 'vitest'
import { LEAD_FIELDS } from './leadFields'
import { filterFields, findOpenToken, getBestMatchIndex, replaceWithToken } from './templateEditing'

const keys = (query: string) => filterFields(LEAD_FIELDS, query).map((field) => field.key)
const bestMatch = (query: string) => {
  const fields = filterFields(LEAD_FIELDS, query)
  return fields[getBestMatchIndex(fields, query)]?.key
}

describe('findOpenToken', () => {
  it('finds the token being typed at the caret', () => {
    expect(findOpenToken('Hi {', 4)).toEqual({ start: 3, end: 4, query: '' })
    expect(findOpenToken('Hi {fir there', 7)).toEqual({ start: 3, end: 7, query: 'fir' })
  })

  it('covers the whole token when the caret is inside a complete one', () => {
    expect(findOpenToken('Hi {firstName}!', 6)).toEqual({ start: 3, end: 14, query: 'fi' })
  })

  it('ignores text outside a token', () => {
    expect(findOpenToken('Hi', 2)).toBeNull()
    expect(findOpenToken('Hi {firstName}', 14)).toBeNull()
    expect(findOpenToken('Hi {first name', 14)).toBeNull()
  })
})

describe('replaceWithToken', () => {
  it('inserts at the caret and returns the new caret position', () => {
    expect(replaceWithToken('Hi !', { start: 3, end: 3 }, 'email')).toEqual({
      text: 'Hi {email}!',
      caret: 10,
    })
  })

  it('replaces a selection or partial token', () => {
    expect(replaceWithToken('Hi {fi there', { start: 3, end: 6 }, 'firstName')).toEqual({
      text: 'Hi {firstName} there',
      caret: 14,
    })
  })
})

describe('filterFields', () => {
  it('returns every field for a blank query', () => {
    expect(keys(' ')).toHaveLength(LEAD_FIELDS.length)
  })

  it('matches label, key and group, ignoring case', () => {
    expect(keys('YEARS AT')).toEqual(['yearsAtCompany'])
    expect(keys('linkedinurl')).toEqual(['linkedinUrl'])
    expect(keys('contact')).toEqual(['email', 'phoneNumber', 'linkedinUrl'])
    expect(keys('nothing')).toEqual([])
  })
})

describe('getBestMatchIndex', () => {
  it('prefers a field starting with the query over a group match', () => {
    expect(bestMatch('company')).toBe('companyName')
    expect(bestMatch('phone')).toBe('phoneNumber')
  })

  it('falls back to the first result', () => {
    expect(bestMatch('')).toBe('firstName')
    expect(bestMatch('contact')).toBe('email')
  })
})
