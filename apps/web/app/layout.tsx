import type { Metadata } from 'next'
import { headers } from 'next/headers'
import SiteAnalytics from '@/components/analytics'
import { AccountProvider } from '@/lib/account'
import { ThemeProvider, themeScript } from '@/lib/theme'
import './styles.css'

export const metadata: Metadata = {
  title: 'PairPrep — Mock coding interviews',
  description: 'Run a mock coding interview with a partner in a shared editor, then review it together.',
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  // Reading the request headers renders every page per request, which lets
  // the theme script carry this response's CSP nonce.
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return <html lang="en" suppressHydrationWarning>
    <head>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
    </head>
    <body>
      <ThemeProvider><AccountProvider>{children}</AccountProvider></ThemeProvider>
      <SiteAnalytics />
    </body>
  </html>
}
