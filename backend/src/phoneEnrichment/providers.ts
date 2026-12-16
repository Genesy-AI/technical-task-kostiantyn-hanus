import { ApplicationFailure } from '@temporalio/common'
import { CountryCode, getCountryCallingCode, isSupportedCountry } from 'libphonenumber-js'
import { parsePhoneNumber } from '../utils/leadImport'
import { resolveCompanyWebsite } from './companyWebsite'
import { PHONE_PROVIDER_ERROR, PHONE_PROVIDERS, PhoneLookupResult, PhoneProviderId } from './config'

const BASE_URL = 'https://api.enginy.ai/api/tmp'

export interface PhoneLead {
  firstName: string
  lastName: string
  email: string
  jobTitle: string | null
  companyWebsite: string | null
}

type ProviderRequest = { url: string; headers?: Record<string, string>; body: Record<string, string> }

// What differs between providers. Timeouts, HTTP errors and phone validation are shared below.
interface PhoneProvider {
  // Returns a skip reason when the lead lacks an input the provider requires.
  buildRequest(lead: PhoneLead, apiKey: string): ProviderRequest | { skip: string }
  readPhone(response: Record<string, unknown>): unknown
}

const PROVIDERS: Record<PhoneProviderId, PhoneProvider> = {
  orion: {
    buildRequest: (lead, apiKey) => {
      const companyWebsite = resolveCompanyWebsite(lead)
      if (!companyWebsite) return { skip: 'no company website' }
      return {
        url: `${BASE_URL}/orionConnect`,
        headers: { 'x-auth-me': apiKey },
        body: { fullName: `${lead.firstName} ${lead.lastName}`.trim(), companyWebsite },
      }
    },
    readPhone: (response) => response.phone,
  },
  astra: {
    buildRequest: (lead, apiKey) => ({
      url: `${BASE_URL}/astraDialer`,
      headers: { apiKey },
      body: { email: lead.email },
    }),
    readPhone: (response) => response.phoneNmbr,
  },
  nimbus: {
    buildRequest: (lead, apiKey) => {
      const jobTitle = lead.jobTitle?.trim()
      if (!jobTitle) return { skip: 'no job title' }
      return {
        // "numbus" is the real path, not a typo of ours.
        url: `${BASE_URL}/numbusLookup?${new URLSearchParams({ api: apiKey })}`,
        body: { email: lead.email, jobTitle },
      }
    },
    readPhone: (response) => {
      // Documented as "number", but the live API sends "phoneNmbr".
      const number = response.phoneNmbr ?? response.number
      if (!number) return null
      const country = String(response.countryCode ?? '').toUpperCase()
      return isSupportedCountry(country)
        ? `+${getCountryCallingCode(country as CountryCode)} ${number}`
        : String(number)
    },
  },
}

// Waiting longer than this for one provider is worse than asking the next one.
const MAX_RETRY_AFTER_MS = 60_000

const getRetryAfterMs = (response: Response): number | undefined => {
  const value = response.headers.get('Retry-After')
  if (!value) return undefined
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return ms > 0 ? ms : undefined
}

const isTransientStatus = (status: number) => status >= 500 || status === 408 || status === 429

// One attempt against one provider. Throws retryable failures for transient problems and
// non-retryable ones when repeating the same request cannot help. The messages are shown to users.
export async function lookupPhoneWithProvider(
  id: PhoneProviderId,
  lead: PhoneLead
): Promise<PhoneLookupResult> {
  const provider = PROVIDERS[id]
  const { timeoutMs } = PHONE_PROVIDERS.find((config) => config.id === id)!

  const keyName = `${id.toUpperCase()}_API_KEY`
  const apiKey = process.env[keyName]
  if (!apiKey) {
    throw ApplicationFailure.nonRetryable(`not configured (${keyName} is missing)`, PHONE_PROVIDER_ERROR)
  }

  const request = provider.buildRequest(lead, apiKey)
  if ('skip' in request) return { outcome: 'SKIPPED', reason: request.skip }

  const toRetryableFailure = (error: unknown, fallback: string) =>
    ApplicationFailure.retryable(
      error instanceof Error && error.name === 'TimeoutError' ? 'did not answer in time' : fallback,
      PHONE_PROVIDER_ERROR
    )

  let response: Response
  try {
    response = await fetch(request.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...request.headers },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw toRetryableFailure(error, 'could not be reached')
  }

  if (!response.ok) {
    const retryAfterMs = response.status === 429 ? getRetryAfterMs(response) : undefined
    throw ApplicationFailure.create({
      message: `responded with ${response.status}`,
      type: PHONE_PROVIDER_ERROR,
      nonRetryable: !isTransientStatus(response.status) || (retryAfterMs ?? 0) > MAX_RETRY_AFTER_MS,
      nextRetryDelay: retryAfterMs,
    })
  }

  let json: Record<string, unknown> | null
  try {
    json = (await response.json()) as Record<string, unknown> | null
  } catch (error) {
    throw toRetryableFailure(error, 'sent an unreadable response')
  }

  const phone = parsePhoneNumber(json && provider.readPhone(json))
  return phone ? { outcome: 'FOUND', phone } : { outcome: 'NOT_FOUND' }
}

// Providers announced rate limits. Set e.g. ORION_MAX_RPS=5 once they are known; unset means unlimited.
export const getMaxRequestsPerSecond = (id: PhoneProviderId): number | undefined => {
  const name = `${id.toUpperCase()}_MAX_RPS`
  const value = process.env[name]
  if (!value) return undefined
  const limit = Number(value)
  if (!(limit > 0)) throw new Error(`${name} must be a positive number, got "${value}"`)
  return limit
}
