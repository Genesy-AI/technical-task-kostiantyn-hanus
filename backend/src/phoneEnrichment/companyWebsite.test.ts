import { describe, expect, it } from 'vitest'
import { normalizeWebsite, resolveCompanyWebsite } from './companyWebsite'

describe('normalizeWebsite', () => {
  it.each([
    ['acme.com', 'acme.com'],
    [' https://www.Acme.com/about?x=1 ', 'acme.com'],
    ['http://shop.acme.co.uk:8080', 'shop.acme.co.uk'],
    ['www.acme.com', 'acme.com'],
  ])('turns %s into %s', (value, expected) => {
    expect(normalizeWebsite(value)).toBe(expected)
  })

  it.each(['', '  ', 'acme', 'not a site', 'ftp://acme.com', 'javascript:alert(1)', 'acme..com', '10.0.0.1', 42, null, undefined])(
    'rejects %s',
    (value) => {
      expect(normalizeWebsite(value)).toBeNull()
    }
  )
})

describe('resolveCompanyWebsite', () => {
  it('prefers the stored website over the email domain', () => {
    expect(resolveCompanyWebsite({ companyWebsite: 'acme.com', email: 'ada@other.com' })).toBe('acme.com')
  })

  it('falls back to a work email domain', () => {
    expect(resolveCompanyWebsite({ companyWebsite: null, email: 'ada@Acme.com' })).toBe('acme.com')
  })

  it.each(['ada@gmail.com', 'ada@Yahoo.com', 'ada@yahoo.co.uk', 'ada@hotmail.es', 'ada@outlook.com', 'broken'])(
    'has no website for %s',
    (email) => {
      expect(resolveCompanyWebsite({ companyWebsite: null, email })).toBeNull()
    }
  )
})
