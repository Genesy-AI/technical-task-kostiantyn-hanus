import { describe, it, expect } from 'vitest'
import { isAcceptableCountryCode, normalizeCountryCode } from './countryCodes'

describe('isAcceptableCountryCode', () => {
  it('accepts assigned ISO 3166-1 alpha-2 codes in any case or padding', () => {
    for (const code of ['US', 'es', ' tv ', 'GB']) {
      expect(isAcceptableCountryCode(code)).toBe(true)
    }
  })

  it('accepts a missing country code', () => {
    for (const code of [undefined, null, '', '   ']) {
      expect(isAcceptableCountryCode(code)).toBe(true)
    }
  })

  it('rejects invalid country codes', () => {
    for (const code of ['XXX', '12', 'ZZ', 'UK', 'U', 12, {}]) {
      expect(isAcceptableCountryCode(code)).toBe(false)
    }
  })
})

describe('normalizeCountryCode', () => {
  it('returns the trimmed uppercase code, or null when blank', () => {
    expect(normalizeCountryCode(' es ')).toBe('ES')
    expect(normalizeCountryCode('  ')).toBeNull()
    expect(normalizeCountryCode(undefined)).toBeNull()
  })
})
