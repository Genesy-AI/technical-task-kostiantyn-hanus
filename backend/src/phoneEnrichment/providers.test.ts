import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMaxRequestsPerSecond, lookupPhoneWithProvider, PhoneLead } from './providers'

const lead: PhoneLead = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@work.com',
  jobTitle: 'CTO',
  companyWebsite: 'acme.com',
}

const fetchMock = vi.fn<typeof fetch>()
const respond = (body: unknown, init?: ResponseInit) =>
  fetchMock.mockResolvedValueOnce(
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, ...init })
  )
const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls[0]
  return { url: String(url), headers: init?.headers, method: init?.method, body: JSON.parse(String(init?.body)) }
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('ORION_API_KEY', 'orion-key')
  vi.stubEnv('ASTRA_API_KEY', 'astra-key')
  vi.stubEnv('NIMBUS_API_KEY', 'nimbus key')
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('orion', () => {
  it('sends the full name and website with its auth header', async () => {
    respond({ phone: '2761453831' })

    expect(await lookupPhoneWithProvider('orion', lead)).toEqual({ outcome: 'FOUND', phone: '2761453831' })
    expect(lastRequest()).toMatchObject({
      url: 'https://api.enginy.ai/api/tmp/orionConnect',
      method: 'POST',
      headers: { 'x-auth-me': 'orion-key' },
      body: { fullName: 'Ada Lovelace', companyWebsite: 'acme.com' },
    })
  })

  it('uses the work email domain when the website is missing', async () => {
    respond({ phone: null })

    expect(await lookupPhoneWithProvider('orion', { ...lead, companyWebsite: null })).toEqual({
      outcome: 'NOT_FOUND',
    })
    expect(lastRequest().body.companyWebsite).toBe('work.com')
  })

  it('is skipped without calling the API when no website is known', async () => {
    const result = await lookupPhoneWithProvider('orion', {
      ...lead,
      companyWebsite: null,
      email: 'ada@gmail.com',
    })

    expect(result).toEqual({ outcome: 'SKIPPED', reason: 'no company website' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('astra', () => {
  it('sends the email with its auth header', async () => {
    respond({ phoneNmbr: '9245578786' })

    expect(await lookupPhoneWithProvider('astra', lead)).toEqual({ outcome: 'FOUND', phone: '9245578786' })
    expect(lastRequest()).toMatchObject({
      url: 'https://api.enginy.ai/api/tmp/astraDialer',
      headers: { apiKey: 'astra-key' },
      body: { email: 'ada@work.com' },
    })
  })

  it.each([{}, { phoneNmbr: null }, { phoneNmbr: '' }, { phoneNmbr: 'n/a' }, null])(
    'treats %j as not found',
    async (body) => {
      respond(body)
      expect(await lookupPhoneWithProvider('astra', lead)).toEqual({ outcome: 'NOT_FOUND' })
    }
  )
})

describe('nimbus', () => {
  it('sends email and job title with the key in the query string', async () => {
    respond({ phoneNmbr: 1459396775, countryCode: 'ES' })

    expect(await lookupPhoneWithProvider('nimbus', lead)).toEqual({ outcome: 'FOUND', phone: '+34 1459396775' })
    expect(lastRequest()).toMatchObject({
      url: 'https://api.enginy.ai/api/tmp/numbusLookup?api=nimbus+key',
      body: { email: 'ada@work.com', jobTitle: 'CTO' },
    })
  })

  it('also reads the documented "number" field', async () => {
    respond({ number: 2025550123, countryCode: 'us' })
    expect(await lookupPhoneWithProvider('nimbus', lead)).toEqual({ outcome: 'FOUND', phone: '+1 2025550123' })
  })

  it('keeps the number without a dial code when the country is unknown', async () => {
    respond({ phoneNmbr: 2025550123, countryCode: 'XX' })
    expect(await lookupPhoneWithProvider('nimbus', lead)).toEqual({ outcome: 'FOUND', phone: '2025550123' })
  })

  it('is skipped without a job title', async () => {
    expect(await lookupPhoneWithProvider('nimbus', { ...lead, jobTitle: ' ' })).toEqual({
      outcome: 'SKIPPED',
      reason: 'no job title',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('errors', () => {
  it.each([400, 401, 403, 404])('does not retry a %i', async (status) => {
    respond('Unauthorized', { status })
    await expect(lookupPhoneWithProvider('astra', lead)).rejects.toMatchObject({
      message: `responded with ${status}`,
      nonRetryable: true,
    })
  })

  it.each([408, 429, 500, 503])('retries a %i', async (status) => {
    respond({ message: 'x' }, { status })
    await expect(lookupPhoneWithProvider('astra', lead)).rejects.toMatchObject({ nonRetryable: false })
  })

  it('waits as long as a 429 asks for, in seconds or as a date', async () => {
    respond('', { status: 429, headers: { 'Retry-After': '7' } })
    await expect(lookupPhoneWithProvider('astra', lead)).rejects.toMatchObject({ nextRetryDelay: 7000 })

    respond('', { status: 429, headers: { 'Retry-After': new Date(Date.now() + 10_000).toUTCString() } })
    const error = await lookupPhoneWithProvider('astra', lead).catch((e) => e)
    expect(error.nextRetryDelay).toBeGreaterThan(8000)
    expect(error.nextRetryDelay).toBeLessThanOrEqual(10_000)

    respond('', { status: 429, headers: { 'Retry-After': 'soon' } })
    await expect(lookupPhoneWithProvider('astra', lead)).rejects.toMatchObject({ nextRetryDelay: undefined })
  })

  it('gives up on a provider that asks to wait longer than a minute', async () => {
    respond('', { status: 429, headers: { 'Retry-After': '86400' } })
    await expect(lookupPhoneWithProvider('astra', lead)).rejects.toMatchObject({ nonRetryable: true })
  })

  it('retries timeouts, network errors and unreadable bodies with a readable message', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('aborted', 'TimeoutError'))
    await expect(lookupPhoneWithProvider('orion', lead)).rejects.toMatchObject({
      message: 'did not answer in time',
      nonRetryable: false,
    })

    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    await expect(lookupPhoneWithProvider('orion', lead)).rejects.toMatchObject({
      message: 'could not be reached',
      nonRetryable: false,
    })

    respond('<html>')
    await expect(lookupPhoneWithProvider('orion', lead)).rejects.toMatchObject({
      message: 'sent an unreadable response',
      nonRetryable: false,
    })
  })

  it('fails at once when the API key is missing', async () => {
    vi.stubEnv('ORION_API_KEY', '')
    await expect(lookupPhoneWithProvider('orion', lead)).rejects.toMatchObject({
      message: 'not configured (ORION_API_KEY is missing)',
      nonRetryable: true,
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('getMaxRequestsPerSecond', () => {
  it('is unlimited unless the env var is set', () => {
    vi.stubEnv('ORION_MAX_RPS', '')
    expect(getMaxRequestsPerSecond('orion')).toBeUndefined()
    vi.stubEnv('ORION_MAX_RPS', '0.5')
    expect(getMaxRequestsPerSecond('orion')).toBe(0.5)
  })

  it.each(['0', '-1', 'fast'])('rejects %s', (value) => {
    vi.stubEnv('ORION_MAX_RPS', value)
    expect(() => getMaxRequestsPerSecond('orion')).toThrow('ORION_MAX_RPS must be a positive number')
  })
})
