const DOMAIN = /^([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]$/

// Bare hostname of an http(s) URL or domain ("https://www.acme.com/about" becomes "acme.com"),
// or null when the value is not a website. Keep in sync with frontend/src/utils/leadFields.ts.
export const normalizeWebsite = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    const hostname = url.hostname.replace(/^www\./, '')
    return DOMAIN.test(hostname) ? hostname : null
  } catch {
    return null
  }
}

// Mailbox providers, whatever their country suffix: the domain says nothing about the employer.
const FREE_MAILBOX =
  /^(gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|web|mail|yandex|zoho|qq|163)\.(com?\.)?[a-z]{2,3}$/

// The stored website, or the domain of a work email address when there is none.
export const resolveCompanyWebsite = (lead: {
  companyWebsite: string | null
  email: string
}): string | null => {
  const website = normalizeWebsite(lead.companyWebsite)
  if (website) return website

  const domain = lead.email.includes('@') ? normalizeWebsite(lead.email.split('@').pop()) : null
  return domain && !FREE_MAILBOX.test(domain) ? domain : null
}
