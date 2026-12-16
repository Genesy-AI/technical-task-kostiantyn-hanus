// Imported by the workflow, so this file must stay free of env, network and database code.

// Providers in the order they are tried. timeoutMs is per attempt, set from measured response times:
// Orion answers in about 4.3s, Astra in up to 1.3s and Nimbus in up to 2.5s.
export const PHONE_PROVIDERS = [
  { id: 'orion', name: 'Orion Connect', taskQueue: 'phone-orion', timeoutMs: 8_000 },
  { id: 'astra', name: 'Astra Dialer', taskQueue: 'phone-astra', timeoutMs: 3_000 },
  { id: 'nimbus', name: 'Nimbus Lookup', taskQueue: 'phone-nimbus', timeoutMs: 5_000 },
] as const

export type PhoneProviderConfig = (typeof PHONE_PROVIDERS)[number]
export type PhoneProviderId = PhoneProviderConfig['id']

export type PhoneEnrichmentStatus = 'PENDING' | 'FOUND' | 'NO_DATA' | 'FAILED'

export interface PhoneEnrichmentStep {
  provider: PhoneProviderId
  outcome: 'RUNNING' | 'FOUND' | 'NOT_FOUND' | 'SKIPPED' | 'ERROR'
  // Why the provider was skipped or failed. Shown to the user.
  reason?: string
}

// Type of failures whose message is written for users. Any other error message stays internal.
export const PHONE_PROVIDER_ERROR = 'PhoneProviderError'

export type PhoneLookupResult =
  | { outcome: 'FOUND'; phone: string }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'SKIPPED'; reason: string }
  // Someone else, such as a CSV import, set a phone while the workflow was running.
  | { outcome: 'ALREADY_HAS_PHONE' }
