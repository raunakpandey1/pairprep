'use client'

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next'

/**
 * Vercel Web Analytics: cookie-free page views. A room's URL is its invite
 * link, so room IDs are replaced with a placeholder before anything is sent,
 * and query strings and fragments are dropped.
 */
export function redactUrl(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url)
  url.pathname = url.pathname.replace(/^\/rooms\/[^/]+/, '/rooms/[id]')
  url.search = ''
  url.hash = ''
  return { ...event, url: url.toString() }
}

export default function SiteAnalytics() {
  return <Analytics beforeSend={redactUrl} />
}
