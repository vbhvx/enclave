import type { MetadataRoute } from 'next'

const base = () => (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '')

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/app', '/account', '/api', '/onboarding', '/support', '/dev', '/invite'] }],
    sitemap: `${base()}/sitemap.xml`,
  }
}
