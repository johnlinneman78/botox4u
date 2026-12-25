import type { Metadata } from 'next'
import { NICHE } from '@/config/niche'
import { Suspense } from 'react'
import { Cormorant_Garamond, DM_Sans } from 'next/font/google'
import './globals.css'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import GoogleAnalytics from '@/components/seo/GoogleAnalytics'
import Script from 'next/script'
import { Analytics } from '@vercel/analytics/next'

// Nov 11, 2026: every page renders on demand so this middleware — including
// the Singapore geo block — runs on every request. Static and ISR pages were
// served from the edge cache without middleware ever running, which let
// Singapore bots through on cached pages (and into GA4). At this traffic
// level the extra serverless renders are trivial, and city pages now show
// new posted prices immediately instead of needing a redeploy.
export const dynamic = 'force-dynamic'

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600'],
  variable: '--font-cormorant',
  display: 'swap',
})

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
})

export const metadata: Metadata = {
  title: `Best ${NICHE.name} Injectors & MedSpas Near You | ${NICHE.siteName}`,
  description: `Compare local injectors using Clarity Score™ — independent data on injection quality, credentials, and real pricing. Find natural results, ranked by data.`,
  keywords: `${NICHE.name.toLowerCase()} near me, best fillers, medspa rankings, injector scores, natural ${NICHE.name.toLowerCase()}, lip filler, daxxify, polynucleotides, aesthetic directory`,
  metadataBase: new URL(`https://${NICHE.domain}`),
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.svg',
  },
  openGraph: {
    title: `${NICHE.siteName} — Find & Compare the Best ${NICHE.name} Injectors Near You`,
    description: `Compare Botox and filler providers by patient reviews and published prices. Share what you paid to help build real price ranges. Rankings can't be bought.`,
    type: 'website',
    url: `https://${NICHE.domain}`,
    siteName: NICHE.siteName,
  }
}

import { ExitIntentModal } from '@/components/ui/ExitIntentModal'

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const GA_ID = process.env.NEXT_PUBLIC_GA_ID || ''

  return (
    <html lang="en" className={`${cormorant.variable} ${dmSans.variable}`}>
      <head>
        <meta name="fo-verify" content="1a99ebf7-424d-4ceb-88c1-8190d2104166" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Organization",
              "name": NICHE.siteName,
              "url": `https://${NICHE.domain}`,
              "description": `Find and compare ${NICHE.name.toLowerCase()} injectors ranked by Clarity Score™`,
              "address": {
                "@type": "PostalAddress",
                "addressLocality": "Portland",
                "addressRegion": "OR",
                "addressCountry": "US"
              }
            })
          }}
        />
        {/* Google Analytics bootstrap.
            These are plain <script> tags in <head> on purpose. next/script's
            "beforeInteractive" is only honoured when written directly in the
            root layout, and even here a raw tag is the dependable way to get
            gtag defined and configured BEFORE React hydrates — otherwise the
            first page_view of every visit is lost. send_page_view is off
            because GoogleAnalytics.tsx sends each view itself, including the
            first, so App Router navigations are counted too. */}
        {GA_ID && (
          <>
            <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} />
            <script
              id="ga-bootstrap"
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${GA_ID}',{send_page_view:false,anonymize_ip:true,page_location:window.location.origin+window.location.pathname});`,
              }}
            />
          </>
        )}
      </head>
      <body style={{ fontFamily: 'var(--font-body)' }} suppressHydrationWarning>
        <Script
          src="https://analytics.ahrefs.com/analytics.js"
          data-key="KXz5/TWsizsa5WSiUjnpWA"
          async
          strategy="afterInteractive"
        />
        <Suspense fallback={null}>
          <GoogleAnalytics GA_MEASUREMENT_ID={process.env.NEXT_PUBLIC_GA_ID || ''} />
        </Suspense>
        <Navbar />
        <main className="min-h-screen">{children}</main>
        <Footer />
        <ExitIntentModal />
        <Analytics />
      </body>
    </html>
  )
}
