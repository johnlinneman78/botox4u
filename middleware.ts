import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { parseCoordinateStrings } from '@/lib/utils/geo'

// Comma-separated list of emails allowed into /admin, e.g. "you@example.com".
// If it is unset, /admin is closed to everyone.
function isAdminEmail(email: string | undefined | null): boolean {
    if (!email) return false
    const allowed = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean)
    return allowed.includes(email.toLowerCase())
}

// First segments under /provider that are app routes, not provider slugs.
// The 410 check for dead listings must never touch these.
const PROVIDER_RESERVED_ROUTES = new Set([
    'claim',
    'dashboard',
    'login',
    'new',
    'set-password',
    'signup',
    'verify',
])

// API rate limiting (Nov 18, 2026) — in-memory sliding window, per client IP.
//
// Why: the baseline self-test showed quiz-submit, newsletter, subscribe and
// the open GET routes accepted unlimited rapid requests from one IP, and
// /api/providers?limit=2000 returned 988 full provider records in a single
// call. A few routes already limit themselves in-route (price-reports and
// pulse-submissions: 5/min; concierge: 10/min); this middleware layer covers
// the routes that had nothing.
//
// Limits (per IP, 60-second sliding window):
//   SUBMIT — 5/min: POST/PUT/PATCH/DELETE to /api/*, plus GET /api/digest?run=1
//     (that query string triggers a real email to John, so it counts as a send).
//     Covers quiz-submit, newsletter, subscribe, price-reports, pulse-submissions.
//   READ — 60/min: every other /api/* request (city-price, price-pool,
//     /api/providers, /api/v1/*, digest preview). 60/min still lets a real
//     visitor browse, but a bulk pull of 988-record pages gets expensive fast.
// Exempt: /api/webhooks/* — Stripe/Resend deliver here and retries must not
//   be throttled away. (The Resend webhook has no signature check; that is a
//   separate issue, not fixed by rate limiting.)
// IP: first entry of x-forwarded-for (Vercel sets it); 'unknown' when absent.
//   In local dev every curl without the header shares the 'unknown' bucket.
//
// HONEST LIMITATION: this state lives in one server instance's memory. On
// Vercel, each serverless instance has its own map, so an attacker who
// spreads requests across instances (or rotates IPs) can exceed these
// numbers. The durable upgrade is a shared store (e.g. Upstash Redis),
// which needs John's call — a new account. This layer still stops the
// single-IP hammering that the baseline demonstrated.
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_SUBMIT_MAX = 5
const RATE_LIMIT_READ_MAX = 60
const RATE_LIMIT_MAX_KEYS = 10_000

// key -> timestamps (ms) of requests inside the current window
const rateLimitBuckets = new Map<string, number[]>()

function rateLimitCheck(key: string, max: number, now: number): { allowed: boolean; retryAfterSeconds: number } {
    const cutoff = now - RATE_LIMIT_WINDOW_MS
    let hits = rateLimitBuckets.get(key)
    if (!hits) {
        hits = []
        rateLimitBuckets.set(key, hits)
    }
    // Prune timestamps outside the window, in place.
    let keepFrom = 0
    while (keepFrom < hits.length && hits[keepFrom] <= cutoff) keepFrom++
    if (keepFrom > 0) hits.splice(0, keepFrom)
    if (hits.length >= max) {
        const retryAfterSeconds = Math.max(1, Math.ceil((hits[0] + RATE_LIMIT_WINDOW_MS - now) / 1000))
        return { allowed: false, retryAfterSeconds }
    }
    hits.push(now)
    // Bound memory: drop the oldest bucket when the map grows too large.
    if (rateLimitBuckets.size > RATE_LIMIT_MAX_KEYS) {
        const oldest = rateLimitBuckets.keys().next().value
        if (oldest !== undefined) rateLimitBuckets.delete(oldest)
    }
    return { allowed: true, retryAfterSeconds: 0 }
}

function getClientIp(request: NextRequest): string {
    const forwarded = request.headers.get('x-forwarded-for')
    if (forwarded) return forwarded.split(',')[0].trim() || 'unknown'
    return 'unknown'
}

export async function middleware(request: NextRequest) {
    // Singapore bot block (Nov 6, 2026): ~26% of CDN requests arrive via the
    // Singapore edge as automated crawls (824 GA users, 0s engagement, zero
    // key events, ~2,970 requests/day). No real audience in SG, so turn
    // those requests away before any page, auth, or database work runs.
    // Only an explicit SG blocks; unknown or missing geo is allowed through.
    if (request.headers.get('x-vercel-ip-country') === 'SG') {
        return new NextResponse('Not available in your region.', { status: 403 })
    }

    const path = request.nextUrl.pathname

    // API rate limiting (Nov 18, 2026): /api/* runs through this middleware
    // now (see matcher below). Webhooks are exempt; everything else gets a
    // per-IP sliding window. Under the limit, API requests return early —
    // the page-oriented auth/410 logic below does not apply to /api paths.
    // Note the SG block above now also covers /api/*, since the matcher
    // includes it: SG bot traffic gets a 403 on API routes too, same as pages.
    if (path.startsWith('/api/')) {
        if (!path.startsWith('/api/webhooks/')) {
            const ip = getClientIp(request)
            const method = request.method.toUpperCase()
            const isDigestSend =
                path === '/api/digest' &&
                (request.nextUrl.searchParams.get('run') === '1' ||
                    !!request.headers.get('x-vercel-cron'))
            const isSubmit = isDigestSend || method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE'
            const bucket = isSubmit ? 'api-submit' : 'api-read'
            const max = isSubmit ? RATE_LIMIT_SUBMIT_MAX : RATE_LIMIT_READ_MAX
            const now = Date.now()
            const { allowed, retryAfterSeconds } = rateLimitCheck(`${bucket}:${ip}`, max, now)
            if (!allowed) {
                console.warn(
                    `rate-limit: blocked ${method} ${path} ip=${ip} bucket=${bucket} limit=${max}/${RATE_LIMIT_WINDOW_MS / 1000}s`
                )
                return NextResponse.json(
                    { error: 'Too many requests. Please wait a moment and try again.', retry_after_seconds: retryAfterSeconds },
                    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
                )
            }
        }
        return NextResponse.next()
    }

    // Public pages need nothing from auth: let them through without the
    // Supabase round-trip. (Middleware now runs on every page so the SG
    // block covers the homepage and city pages, not just /provider/*.)
    if (
        !path.startsWith('/provider') &&
        !path.startsWith('/admin') &&
        path !== '/find-providers'
    ) {
        return NextResponse.next()
    }

    // @supabase/ssr middleware pattern: one client for login, dashboard and
    // middleware alike (see lib/supabase/client.ts). The old auth-helpers
    // middleware client disagreed with the dashboard's SSR client about
    // whether a provider was signed in, which produced the Nov 4
    // login↔dashboard redirect loop.
    let supabaseResponse = NextResponse.next({
        request,
    })
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    // RequestCookies.set takes (name, value) only in this
                    // Next version; attributes ride on the response below.
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    )
                    supabaseResponse = NextResponse.next({
                        request,
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    // Dead provider listings return 410 Gone (Nov 11, 2026): the Nov 9 fix
    // took deleted seed listings out of the sitemap, but the pages themselves
    // still answered 404, so Search Console's 404 validation failed (600
    // pending, 2 failed). A 410 tells Google the removal is intentional and
    // counts as a fix for the 404 issue. Only when the lookup succeeds and
    // finds nothing — on any error, fall through to the normal page (which
    // 404s as before), so a database blip can never 410 a live listing.
    // Runs before auth.getUser() so bot traffic on dead URLs gets a fast
    // answer without the auth round-trip.
    if (path.startsWith('/provider/')) {
        const segments = path.split('/').filter(Boolean)
        const slug = segments[1]
        if (
            slug &&
            segments.length === 2 &&
            !PROVIDER_RESERVED_ROUTES.has(slug)
        ) {
            const { data, error } = await supabase
                .from('providers')
                .select('slug')
                .eq('slug', slug)
                .maybeSingle()
            if (!error && !data) {
                return new NextResponse(
                    '<!doctype html><html><head><title>Listing no longer available | VerifiedAesthetics</title><meta name="robots" content="noindex"></head><body style="font-family:sans-serif;max-width:560px;margin:80px auto;padding:0 20px"><h1>This provider listing is no longer available.</h1><p>The provider has been removed from VerifiedAesthetics.</p><p><a href="/find-providers">Browse providers</a></p></body></html>',
                    {
                        status: 410,
                        headers: {
                            'Content-Type': 'text/html; charset=utf-8',
                        },
                    }
                )
            }
        }
    }

    const {
        data: { user },
    } = await supabase.auth.getUser()

    // Admin pages: signed in AND on the ADMIN_EMAILS allowlist
    if (path.startsWith('/admin')) {
        if (!user) {
            return NextResponse.redirect(new URL('/provider/login', request.url))
        }
        if (!isAdminEmail(user?.email)) {
            return new NextResponse('Not found', { status: 404 })
        }
        return supabaseResponse
    }

    // Protect dashboard routes
    if (path.startsWith('/provider/dashboard')) {
        if (!user) {
            return NextResponse.redirect(new URL('/provider/login', request.url))
        }
    }

    // Redirect to dashboard if logged in and trying to access login/register
    if (user && (path === '/provider/login' || path === '/provider/register')) {
        return NextResponse.redirect(new URL('/provider/dashboard', request.url))
    }

    // Intercept incoming legacy coordinate URLs on /find-providers before tracker/analytics execution
    if (path === '/find-providers') {
        const searchParams = request.nextUrl.searchParams
        if (searchParams.has('lat') || searchParams.has('lng')) {
            const rawLatStr = searchParams.get('lat')
            const rawLngStr = searchParams.get('lng')

            const cleanUrl = new URL(request.url)
            cleanUrl.searchParams.delete('lat')
            cleanUrl.searchParams.delete('lng')
            cleanUrl.searchParams.set('sort', 'distance')

            const redirectRes = NextResponse.redirect(cleanUrl, 307)

            // Validate complete coordinate strings before conversion and saving to HttpOnly cookie
            const parsedCoords = parseCoordinateStrings(rawLatStr, rawLngStr)
            if (parsedCoords) {
                redirectRes.cookies.set('user_geo', JSON.stringify(parsedCoords), {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'lax',
                    path: '/',
                })
            }

            return redirectRes
        }
    }

    return supabaseResponse
}

export const config = {
    // Every page and every API route, so the SG block covers the homepage,
    // city pages, provider pages, blog, etc., and the rate limiter above
    // covers /api/*. Next internals and files stay out. The Vercel cron
    // still reaches /api/digest fine: it calls once a day, far under the
    // submit limit, and the cron's send counts as a submit, not a read.
    matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
}
