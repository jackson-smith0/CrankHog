import { describe, expect, it } from 'vitest'
import { CONTACT_EMAIL, contactMailto, isContactMailto, TERMS_URL } from './contact'

describe('the developer’s contact address', () => {
  it('makes a mail link, with a subject when asked', () => {
    expect(CONTACT_EMAIL).toBe('crankhogapp@gmail.com')
    expect(contactMailto()).toBe('mailto:crankhogapp@gmail.com')
    expect(contactMailto('CrankHog report')).toBe('mailto:crankhogapp@gmail.com?subject=CrankHog%20report')
    expect(TERMS_URL).toBe('https://crankhog.app/terms/')
  })

  it('recognises only a mail link to the developer, with nothing added', () => {
    expect(isContactMailto(contactMailto())).toBe(true)
    expect(isContactMailto(contactMailto('CrankHog Community'))).toBe(true)
    expect(isContactMailto('mailto:someone@example.com')).toBe(false)
    expect(isContactMailto('mailto:crankhogapp@gmail.com?subject=hi&bcc=someone@example.com')).toBe(false)
    expect(isContactMailto('mailto:crankhogapp@gmail.com,someone@example.com')).toBe(false)
    expect(isContactMailto('https://crankhog.app')).toBe(false)
  })
})
