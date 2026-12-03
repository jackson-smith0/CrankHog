// How riders reach the developer: for reports, questions and anything else.
// Published on purpose (App Store guideline 1.2 asks for it): Ray chose this
// address for CrankHog, so it's fine in the app, the site and this repo.

export const CONTACT_EMAIL = 'crankhogapp@gmail.com'

export const SITE_URL = 'https://crankhog.app'
export const TERMS_URL = `${SITE_URL}/terms/`
export const PRIVACY_URL = `${SITE_URL}/privacy/`

/** Hosts the contact links open on, for the main process's external-link allowlist. */
export const CONTACT_HOSTS = ['crankhog.app'] as const

/** A mailto: link to the developer, with a subject when given. */
export function contactMailto(subject?: string): string {
  return `mailto:${CONTACT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`
}

/** Whether a link is a mailto: to the developer and nobody else (the main process opens only that one). */
export function isContactMailto(url: string): boolean {
  return /^mailto:crankhogapp@gmail\.com(?:\?subject=[^&#]*)?$/i.test(url)
}
