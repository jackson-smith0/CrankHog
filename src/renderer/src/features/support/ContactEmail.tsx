import type { MouseEvent } from 'react'
import { CONTACT_EMAIL, contactMailto } from '@core/support/contact'
import { bridge } from '../../platform/bridge'
import { cn } from '../../ui/cn'

/**
 * The developer's address (core/support/contact.ts), written out so it can be
 * read or copied on a device with no mail app, and opening a new email when
 * clicked.
 */
export function ContactEmail({ subject, className }: { subject?: string; className?: string }) {
  const url = contactMailto(subject)
  const open = (e: MouseEvent) => {
    e.preventDefault()
    void bridge().invoke('files.openUrl', { url })
  }
  return (
    <a href={url} onClick={open} className={cn('text-accent underline underline-offset-2', className)} data-testid="contact-email">
      {CONTACT_EMAIL}
    </a>
  )
}
