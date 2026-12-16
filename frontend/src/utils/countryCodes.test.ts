import { describe, it, expect } from 'vitest'
import { isValidCountryCode, normalizeCountryCode } from './countryCodes'

describe('isValidCountryCode', () => {
  it('accepts assigned ISO 3166-1 alpha-2 codes', () => {
    for (const code of ['US', 'ES', 'TV', 'GB', 'ZW']) {
      expect(isValidCountryCode(code)).toBe(true)
    }
  })

  it('rejects unassigned, malformed or non-normalized codes', () => {
    for (const code of ['XXX', '12', 'ZZ', 'UK', 'us', '', 'U']) {
      expect(isValidCountryCode(code)).toBe(false)
    }
  })
})

describe('normalizeCountryCode', () => {
  it('trims and uppercases', () => {
    expect(normalizeCountryCode('  es ')).toBe('ES')
  })
})
