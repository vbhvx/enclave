import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import { ToastProvider } from '@/components/ui/toast'
import { THEME_COOKIE } from '@/lib/server/session'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? 'http://localhost:3000'),
  title: { default: 'Enclave: multi-tenancy for SaaS', template: '%s | Enclave' },
  description: 'Organizations, memberships, roles, invitations, plan limits and a tenant isolation console, as a subsystem you can drop into a SaaS product.',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: '32x32' },
    ],
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
}
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f3f3ef' }, { media: '(prefers-color-scheme: dark)', color: '#0e1411' }] }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get(THEME_COOKIE)?.value
  const attr = theme === 'light' || theme === 'dark' ? theme : undefined
  return (
    <html lang="en" data-theme={attr} className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  )
}
